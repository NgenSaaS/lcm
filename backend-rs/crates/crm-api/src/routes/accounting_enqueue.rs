//! Enqueue helpers for accounting_sync_outbox (Python accounting_sync parity).

use serde_json::{json, Value};
use sqlx::PgPool;
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SyncTrigger {
    #[allow(dead_code)] // wired when invoice-issue → outbox lands
    Issued,
    Paid,
    Manual,
}

fn should_enqueue(enabled: bool, provider: &str, sync_mode: &str, trigger: SyncTrigger) -> bool {
    if !enabled || provider.is_empty() || provider == "none" {
        return false;
    }
    let mode = sync_mode.to_lowercase();
    match trigger {
        SyncTrigger::Manual => true,
        SyncTrigger::Paid => matches!(mode.as_str(), "on_paid" | "on_issued"),
        SyncTrigger::Issued => mode == "on_issued",
    }
}

pub async fn invoice_payload(db: &PgPool, invoice_id: &str, tenant_id: &str) -> Option<Value> {
    let row: Option<(
        String,
        Option<String>,
        Option<String>,
        Option<f64>,
        Option<f64>,
        Option<f64>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
    )> = sqlx::query_as(
        r#"SELECT i.id, i.invoice_id, i.client_id,
                  i.total_amount::float8, i.paid_amount::float8, i.due_amount::float8,
                  i.currency_code, i.payment_status_code,
                  c.client_name, c.company_name, c.gst_tax_id
           FROM invoices i
           LEFT JOIN clients c ON c.id = i.client_id AND c.tenant_id = i.tenant_id
           WHERE i.id = $1 AND i.tenant_id = $2"#,
    )
    .bind(invoice_id)
    .bind(tenant_id)
    .fetch_optional(db)
    .await
    .ok()
    .flatten();

    let (
        id,
        invoice_label,
        client_id,
        total,
        paid,
        due,
        currency,
        pay_status,
        client_name,
        company_name,
        gst,
    ) = row?;

    let lines: Vec<(Option<String>, Option<f64>, Option<f64>, Option<f64>)> = sqlx::query_as(
        r#"SELECT name, quantity::float8, price::float8, tax_percent::float8
           FROM invoice_items WHERE invoice_id = $1 ORDER BY position, id"#,
    )
    .bind(&id)
    .fetch_all(db)
    .await
    .unwrap_or_default();

    let mut tax = 0.0_f64;
    let line_json: Vec<Value> = lines
        .into_iter()
        .map(|(desc, qty, price, tax_pct)| {
            let q = qty.unwrap_or(0.0);
            let p = price.unwrap_or(0.0);
            let tp = tax_pct.unwrap_or(0.0);
            tax += p * q * (tp / 100.0);
            json!({
                "description": desc,
                "quantity": q,
                "price": p,
                "taxPercent": tp
            })
        })
        .collect();

    Some(json!({
        "id": id,
        "invoiceId": invoice_label.unwrap_or(id.clone()),
        "clientId": client_id,
        "clientName": client_name,
        "companyName": company_name,
        "gstTaxId": gst,
        "currency": currency.unwrap_or_else(|| "INR".into()),
        "totalAmount": total.unwrap_or(0.0),
        "paidAmount": paid.unwrap_or(0.0),
        "dueAmount": due.unwrap_or(0.0),
        "paymentStatus": pay_status,
        "tax": (tax * 100.0).round() / 100.0,
        "lines": line_json,
    }))
}

pub async fn enqueue_sync(
    db: &PgPool,
    tenant_id: &str,
    event: &str,
    entity_type: &str,
    entity_id: &str,
    payload: Value,
    idempotency_suffix: &str,
) -> anyhow::Result<Option<(String, String)>> {
    let settings: Option<(String, bool)> = sqlx::query_as(
        r#"SELECT COALESCE(provider,'none'), COALESCE(enabled,false)
           FROM accounting_sync_settings WHERE tenant_id = $1"#,
    )
    .bind(tenant_id)
    .fetch_optional(db)
    .await?;

    let Some((provider, enabled)) = settings else {
        return Ok(None);
    };
    if !enabled || provider == "none" || provider.is_empty() {
        return Ok(None);
    }

    let key = format!("{tenant_id}:{entity_type}:{entity_id}:{event}:{idempotency_suffix}");
    let existing: Option<(String, String)> = sqlx::query_as(
        r#"SELECT id, status FROM accounting_sync_outbox
           WHERE tenant_id = $1 AND idempotency_key = $2"#,
    )
    .bind(tenant_id)
    .bind(&key)
    .fetch_optional(db)
    .await?;

    if let Some((id, status)) = existing {
        if matches!(status.as_str(), "pending" | "processing" | "delivered") {
            return Ok(Some((id, status)));
        }
        // dead → allow re-insert after delete
        let _ = sqlx::query(
            "DELETE FROM accounting_sync_outbox WHERE tenant_id = $1 AND idempotency_key = $2",
        )
        .bind(tenant_id)
        .bind(&key)
        .execute(db)
        .await;
    }

    let id = format!("aob_{}", &Uuid::new_v4().simple().to_string()[..16]);
    sqlx::query(
        r#"INSERT INTO accounting_sync_outbox
           (id, tenant_id, event, entity_type, entity_id, idempotency_key, payload_json,
            status, attempts, provider, next_retry_at, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',0,$8,NOW(),NOW(),NOW())"#,
    )
    .bind(&id)
    .bind(tenant_id)
    .bind(event)
    .bind(entity_type)
    .bind(entity_id)
    .bind(&key)
    .bind(&payload)
    .bind(&provider)
    .execute(db)
    .await?;

    Ok(Some((id, "pending".into())))
}

pub async fn maybe_enqueue_invoice(
    db: &PgPool,
    invoice_id: &str,
    tenant_id: &str,
    trigger: SyncTrigger,
    extra: Option<Value>,
) -> anyhow::Result<Option<(String, String)>> {
    let settings: Option<(String, bool, String)> = sqlx::query_as(
        r#"SELECT COALESCE(provider,'none'), COALESCE(enabled,false), COALESCE(sync_mode,'on_paid')
           FROM accounting_sync_settings WHERE tenant_id = $1"#,
    )
    .bind(tenant_id)
    .fetch_optional(db)
    .await?;

    let Some((provider, enabled, sync_mode)) = settings else {
        return Ok(None);
    };
    if !should_enqueue(enabled, &provider, &sync_mode, trigger) {
        return Ok(None);
    }

    let mut payload = match invoice_payload(db, invoice_id, tenant_id).await {
        Some(p) => p,
        None => return Ok(None),
    };
    if let Some(ex) = extra {
        if let (Some(obj), Some(extra_obj)) = (payload.as_object_mut(), ex.as_object()) {
            for (k, v) in extra_obj {
                obj.insert(k.clone(), v.clone());
            }
        }
    }

    let (event, suffix) = match trigger {
        SyncTrigger::Paid => {
            let intent = payload
                .get("paymentIntentId")
                .and_then(|v| v.as_str())
                .unwrap_or("v1");
            ("payment.create", intent.to_string())
        }
        SyncTrigger::Issued | SyncTrigger::Manual => ("invoice.create", "v1".into()),
    };

    enqueue_sync(
        db, tenant_id, event, "invoice", invoice_id, payload, &suffix,
    )
    .await
}
