//! Async worker for `lcm.doc-extract`.

use anyhow::Result;
use lcm_db::DbConfig;
use lcm_doc_extract::process_job;
use lcm_kafka::{bus_from_env, Bus, TOPIC_DOC_EXTRACT};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let cfg = DbConfig::from_env();
    let pool = lcm_db::connect_pool(&cfg).await?;
    let bus = bus_from_env().await?;
    tracing::info!(topic = TOPIC_DOC_EXTRACT, "worker-doc-extract started");

    loop {
        match &bus {
            Bus::Redis(rb) => {
                let msgs = rb
                    .read_group(TOPIC_DOC_EXTRACT, "doc-extract", "worker-1", 5)
                    .await
                    .unwrap_or_default();
                for (id, env) in msgs {
                    if let Some(job_id) = env.payload.get("jobId").and_then(|v| v.as_str()) {
                        if let Err(e) = process_job(&pool, job_id).await {
                            tracing::error!(job_id, error = %e, "doc extract failed");
                            let _ = sqlx_mark_failed(&pool, job_id, &e.to_string()).await;
                        }
                    }
                    let _ = rb.ack(TOPIC_DOC_EXTRACT, "doc-extract", &id).await;
                }
            }
            Bus::Local(_) => {
                tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            }
        }
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    }
}

async fn sqlx_mark_failed(pool: &sqlx::PgPool, job_id: &str, err: &str) -> Result<()> {
    sqlx::query(
        r#"UPDATE doc_extract_jobs
           SET status = 'failed', error = $2, completed_at = NOW()
           WHERE id = $1 AND status IN ('queued', 'processing')"#,
    )
    .bind(job_id)
    .bind(err)
    .execute(pool)
    .await?;
    Ok(())
}
