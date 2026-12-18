//! Threshold-based enquiry-draft auto-approval worker (ADR-0003).
//!
//! Every `AUTO_APPROVE_INTERVAL_SECS` it discovers sales members with pending drafts in tenants
//! that have an enabled policy, and for each runs `lcm_enquiry::automation::run_for_member` inside
//! an RLS-enforced tenant transaction. Approval decisions are deterministic backend rules — the AI
//! extraction never approves anything.
//!
//! Reliability: transient failures are retried with exponential backoff (policy `max_retries`,
//! default 3); a member whose run still fails is recorded as a `failed` run (dead-letter row in
//! `auto_approval_runs`) and retried on the next tick. Concurrent replicas are safe (per-member
//! advisory lock + `SKIP LOCKED`). SIGTERM/Ctrl-C finish the current member, then exit.
//!
//! It also delivers queued `notification_outbox` e-mails through Brevo (see `notify`).

mod notify;

use anyhow::Result;
use lcm_db::{begin_tenant_tx, connect_pool, DbConfig};
use lcm_enquiry::automation::{members_with_pending_drafts, run_for_member};
use sqlx::PgPool;
use std::time::Duration;
use tokio::sync::watch;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

fn env_u64(key: &str, default: u64) -> u64 {
    std::env::var(key)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
}

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    let json_logs = std::env::var("ENVIRONMENT").ok().as_deref() == Some("production");
    let filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| "info,sqlx=warn".into());
    if json_logs {
        tracing_subscriber::registry()
            .with(filter)
            .with(tracing_subscriber::fmt::layer().json())
            .init();
    } else {
        tracing_subscriber::registry()
            .with(filter)
            .with(tracing_subscriber::fmt::layer())
            .init();
    }

    let pool = connect_pool(&DbConfig::from_env()).await?;
    let interval = Duration::from_secs(env_u64("AUTO_APPROVE_INTERVAL_SECS", 60).max(10));
    let max_retries = env_u64("AUTO_APPROVE_MAX_RETRIES", 3) as u32;

    let (stop_tx, mut stop_rx) = watch::channel(false);
    tokio::spawn(async move {
        shutdown_signal().await;
        let _ = stop_tx.send(true);
    });

    let notifier = tokio::spawn(notify::run(pool.clone(), stop_rx.clone()));
    tracing::info!(
        interval_secs = interval.as_secs(),
        "worker-auto-approve started"
    );
    loop {
        if *stop_rx.borrow() {
            break;
        }
        if let Err(e) = tick(&pool, max_retries, &stop_rx).await {
            tracing::error!(error = %format!("{e:#}"), "auto-approve tick failed");
        }
        tokio::select! {
            _ = tokio::time::sleep(interval) => {}
            _ = stop_rx.changed() => {}
        }
    }
    let _ = tokio::time::timeout(Duration::from_secs(20), notifier).await;
    tracing::info!("worker-auto-approve stopped");
    Ok(())
}

async fn tick(pool: &PgPool, max_retries: u32, stop: &watch::Receiver<bool>) -> Result<()> {
    let members = members_with_pending_drafts(pool).await?;
    for (tenant_id, user_id) in members {
        if *stop.borrow() {
            break;
        }
        let mut attempt = 0;
        loop {
            match run_once(pool, &tenant_id, &user_id).await {
                Ok(report) => {
                    if report.triggered {
                        tracing::info!(
                            tenant_id = %tenant_id,
                            sales_user_id = %user_id,
                            pending_eligible = report.pending_eligible,
                            threshold = report.threshold,
                            approved = report.approved.len(),
                            skipped = report.skipped.len(),
                            run_id = %report.run_id,
                            "auto-approval run completed"
                        );
                    }
                    break;
                }
                Err(e) if attempt < max_retries => {
                    attempt += 1;
                    let backoff = Duration::from_millis(250 * 2u64.pow(attempt));
                    tracing::warn!(tenant_id = %tenant_id, sales_user_id = %user_id, attempt,
                        error = %format!("{e:#}"), "auto-approval run failed; retrying");
                    tokio::time::sleep(backoff).await;
                }
                Err(e) => {
                    tracing::error!(tenant_id = %tenant_id, sales_user_id = %user_id,
                        error = %format!("{e:#}"), "auto-approval run failed permanently");
                    record_failure(pool, &tenant_id, &user_id, &format!("{e:#}")).await;
                    break;
                }
            }
        }
    }
    Ok(())
}

async fn run_once(
    pool: &PgPool,
    tenant_id: &str,
    user_id: &str,
) -> Result<lcm_enquiry::automation::RunReport> {
    let mut tx = begin_tenant_tx(pool, tenant_id).await?;
    let report = run_for_member(&mut tx, tenant_id, user_id).await?;
    tx.commit().await?;
    Ok(report)
}

/// Dead-letter record for a member whose run failed after all retries.
async fn record_failure(pool: &PgPool, tenant_id: &str, user_id: &str, error: &str) {
    let res = async {
        let mut tx = begin_tenant_tx(pool, tenant_id).await?;
        sqlx::query(
            r#"INSERT INTO auto_approval_runs
                 (id, tenant_id, sales_user_id, pending_eligible, threshold, status, error, finished_at)
               VALUES ($1,$2,$3,0,0,'failed',$4,NOW())"#,
        )
        .bind(format!("aar_{}", uuid::Uuid::new_v4().simple()))
        .bind(tenant_id)
        .bind(user_id)
        .bind(error.chars().take(2000).collect::<String>())
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        anyhow::Ok(())
    }
    .await;
    if let Err(e) = res {
        tracing::error!(error = %format!("{e:#}"), "could not record failed auto-approval run");
    }
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let term = async {
        if let Ok(mut s) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            s.recv().await;
        }
    };
    #[cfg(not(unix))]
    let term = std::future::pending::<()>();
    tokio::select! {
        _ = ctrl_c => {}
        _ = term => {}
    }
}
