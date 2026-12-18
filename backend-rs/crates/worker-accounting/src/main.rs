//! Drain accounting_sync_outbox with fake / Xero adapters.

use anyhow::Result;
use lcm_auth::decrypt_secret;
use lcm_db::DbConfig;
use lcm_integrations::adapter_for_provider;
use serde_json::{json, Value};
use sqlx::PgPool;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};
use uuid::Uuid;

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::new(
            std::env::var("RUST_LOG").unwrap_or_else(|_| "info".into()),
        ))
        .with(tracing_subscriber::fmt::layer())
        .init();

    let cfg = DbConfig::from_env();
    let pool = lcm_db::connect_pool(&cfg).await?;
    tracing::info!("worker-accounting started (outbox drain)");

    loop {
        match drain_batch(&pool).await {
            Ok(0) => {
                tokio::time::sleep(std::time::Duration::from_millis(750)).await;
            }
            Ok(_) => {}
            Err(e) => {
                tracing::error!(error = %e, "accounting drain batch failed");
                tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            }
        }
    }
}

async fn drain_batch(pool: &PgPool) -> Result<usize> {
    let mut tx = pool.begin().await?;
    // Bypass tenant RLS for cross-tenant worker drain (policy allows empty GUC).
    sqlx::query("SELECT set_config('app.tenant_id', '', true)")
        .execute(&mut *tx)
        .await?;

    let jobs: Vec<(String,)> = sqlx::query_as(
        r#"SELECT id FROM accounting_sync_outbox
           WHERE status = 'pending'
             AND (next_retry_at IS NULL OR next_retry_at <= NOW())
             -- Tally jobs are collected by the tenant's Windows agent, not sent from here.
             AND COALESCE(provider, '') <> 'tally_agent'
           ORDER BY created_at ASC
           FOR UPDATE SKIP LOCKED
           LIMIT 25"#,
    )
    .fetch_all(&mut *tx)
    .await?;

    if jobs.is_empty() {
        tx.commit().await?;
        return Ok(0);
    }

    for (job_id,) in &jobs {
        sqlx::query(
            r#"UPDATE accounting_sync_outbox SET status = 'processing', updated_at = NOW()
               WHERE id = $1"#,
        )
        .bind(job_id)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;

    for (job_id,) in jobs {
        if let Err(e) = process_job(pool, &job_id).await {
            tracing::error!(job_id, error = %e, "accounting job failed");
            let _ = sqlx::query(
                r#"UPDATE accounting_sync_outbox SET
                     status = CASE WHEN attempts >= 8 THEN 'dead' ELSE 'pending' END,
                     last_error = $2,
                     next_retry_at = NOW() + (INTERVAL '1 minute' * LEAST(GREATEST(attempts,1), 30)),
                     updated_at = NOW()
                   WHERE id = $1"#,
            )
            .bind(&job_id)
            .bind(e.to_string())
            .execute(pool)
            .await;
        }
    }
    Ok(1)
}

async fn process_job(pool: &PgPool, job_id: &str) -> Result<()> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT set_config('app.tenant_id', '', true)")
        .execute(&mut *tx)
        .await?;

    let job: Option<(
        String,
        String,
        String,
        String,
        String,
        Option<Value>,
        i32,
    )> = sqlx::query_as(
        r#"SELECT tenant_id, event, entity_type, entity_id, COALESCE(provider,''), payload_json, COALESCE(attempts,0)
           FROM accounting_sync_outbox WHERE id = $1"#,
    )
    .bind(job_id)
    .fetch_optional(&mut *tx)
    .await?;

    let Some((tenant_id, event, _etype, entity_id, _prov, payload, attempts)) = job else {
        tx.commit().await?;
        return Ok(());
    };

    sqlx::query(&format!(
        "SELECT set_config('app.tenant_id', '{}', true)",
        tenant_id.replace('\'', "''")
    ))
    .execute(&mut *tx)
    .await?;

    let settings: Option<(String, bool, Option<String>, Option<String>)> = sqlx::query_as(
        r#"SELECT COALESCE(provider,'none'), COALESCE(enabled,false),
                  access_token_encrypted, org_id
           FROM accounting_sync_settings WHERE tenant_id = $1"#,
    )
    .bind(&tenant_id)
    .fetch_optional(&mut *tx)
    .await?;

    let Some((provider, enabled, token_enc, org_id)) = settings else {
        sqlx::query(
            "UPDATE accounting_sync_outbox SET status='dead', last_error='no settings', updated_at=NOW() WHERE id=$1",
        )
        .bind(job_id)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        return Ok(());
    };

    if !enabled || provider == "none" || provider.is_empty() {
        sqlx::query(
            "UPDATE accounting_sync_outbox SET status='dead', last_error='sync disabled', updated_at=NOW() WHERE id=$1",
        )
        .bind(job_id)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        return Ok(());
    }

    sqlx::query(
        r#"UPDATE accounting_sync_outbox SET attempts=$2, provider=$3, updated_at=NOW()
           WHERE id=$1"#,
    )
    .bind(job_id)
    .bind(attempts + 1)
    .bind(&provider)
    .execute(&mut *tx)
    .await?;

    let access = token_enc
        .as_deref()
        .and_then(|t| decrypt_secret(t).ok())
        .filter(|s| !s.is_empty());
    let adapter = adapter_for_provider(&provider, access, org_id.clone())?;
    let mut payload = payload.unwrap_or(json!({}));

    if event == "invoice.create" || event == "invoice.update" {
        if let Some(client_id) = payload.get("clientId").and_then(|v| v.as_str()) {
            let prev = get_remote(&mut tx, &tenant_id, &provider, "customer", client_id).await;
            let cust_payload = json!({
                "id": client_id,
                "clientName": payload.get("clientName"),
                "companyName": payload.get("companyName"),
            });
            let cres = adapter.upsert_customer(&cust_payload, prev.as_deref())?;
            upsert_remote(
                &mut tx,
                &tenant_id,
                &provider,
                "customer",
                client_id,
                &cres.remote_id,
                &cres.meta,
            )
            .await?;
            if let Some(obj) = payload.as_object_mut() {
                obj.insert("remoteCustomerId".into(), json!(cres.remote_id));
            }
        }
        let prev_inv = get_remote(&mut tx, &tenant_id, &provider, "invoice", &entity_id).await;
        let res = adapter.upsert_invoice(&payload, prev_inv.as_deref())?;
        upsert_remote(
            &mut tx,
            &tenant_id,
            &provider,
            "invoice",
            &entity_id,
            &res.remote_id,
            &res.meta,
        )
        .await?;
        sqlx::query(
            r#"UPDATE accounting_sync_outbox SET status='delivered', remote_id=$2, last_error=NULL, updated_at=NOW()
               WHERE id=$1"#,
        )
        .bind(job_id)
        .bind(&res.remote_id)
        .execute(&mut *tx)
        .await?;
    } else if event == "payment.create" {
        let pay_local = payload
            .get("paymentIntentId")
            .and_then(|v| v.as_str())
            .unwrap_or(&entity_id)
            .to_string();
        // Ensure invoice remote exists first when possible.
        let prev_inv = get_remote(&mut tx, &tenant_id, &provider, "invoice", &entity_id).await;
        if prev_inv.is_none() {
            let inv_res = adapter.upsert_invoice(&payload, None)?;
            upsert_remote(
                &mut tx,
                &tenant_id,
                &provider,
                "invoice",
                &entity_id,
                &inv_res.remote_id,
                &inv_res.meta,
            )
            .await?;
            if let Some(obj) = payload.as_object_mut() {
                obj.insert("remoteInvoiceId".into(), json!(inv_res.remote_id));
            }
        } else if let Some(obj) = payload.as_object_mut() {
            obj.insert("remoteInvoiceId".into(), json!(prev_inv));
        }
        let prev = get_remote(&mut tx, &tenant_id, &provider, "payment", &pay_local).await;
        let res = adapter.record_payment(&payload, prev.as_deref())?;
        upsert_remote(
            &mut tx,
            &tenant_id,
            &provider,
            "payment",
            &pay_local,
            &res.remote_id,
            &res.meta,
        )
        .await?;
        sqlx::query(
            r#"UPDATE accounting_sync_outbox SET status='delivered', remote_id=$2, last_error=NULL, updated_at=NOW()
               WHERE id=$1"#,
        )
        .bind(job_id)
        .bind(&res.remote_id)
        .execute(&mut *tx)
        .await?;
    } else {
        sqlx::query(
            "UPDATE accounting_sync_outbox SET status='dead', last_error=$2, updated_at=NOW() WHERE id=$1",
        )
        .bind(job_id)
        .bind(format!("unknown event {event}"))
        .execute(&mut *tx)
        .await?;
    }

    tx.commit().await?;
    tracing::info!(job_id, provider, event, "accounting job delivered");
    Ok(())
}

async fn get_remote(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: &str,
    provider: &str,
    entity_type: &str,
    local_id: &str,
) -> Option<String> {
    sqlx::query_scalar(
        r#"SELECT remote_id FROM accounting_remote_ids
           WHERE tenant_id=$1 AND provider=$2 AND entity_type=$3 AND local_id=$4"#,
    )
    .bind(tenant_id)
    .bind(provider)
    .bind(entity_type)
    .bind(local_id)
    .fetch_optional(&mut **tx)
    .await
    .ok()
    .flatten()
}

async fn upsert_remote(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: &str,
    provider: &str,
    entity_type: &str,
    local_id: &str,
    remote_id: &str,
    meta: &Value,
) -> Result<()> {
    let existing: Option<(String,)> = sqlx::query_as(
        r#"SELECT id FROM accounting_remote_ids
           WHERE tenant_id=$1 AND provider=$2 AND entity_type=$3 AND local_id=$4"#,
    )
    .bind(tenant_id)
    .bind(provider)
    .bind(entity_type)
    .bind(local_id)
    .fetch_optional(&mut **tx)
    .await?;
    if let Some((id,)) = existing {
        sqlx::query(
            r#"UPDATE accounting_remote_ids SET remote_id=$2, remote_meta=$3, updated_at=NOW() WHERE id=$1"#,
        )
        .bind(&id)
        .bind(remote_id)
        .bind(meta)
        .execute(&mut **tx)
        .await?;
    } else {
        let id = format!("arid_{}", &Uuid::new_v4().simple().to_string()[..12]);
        sqlx::query(
            r#"INSERT INTO accounting_remote_ids
               (id, tenant_id, provider, entity_type, local_id, remote_id, remote_meta, created_at, updated_at)
               VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),NOW())"#,
        )
        .bind(&id)
        .bind(tenant_id)
        .bind(provider)
        .bind(entity_type)
        .bind(local_id)
        .bind(remote_id)
        .bind(meta)
        .execute(&mut **tx)
        .await?;
    }
    Ok(())
}
