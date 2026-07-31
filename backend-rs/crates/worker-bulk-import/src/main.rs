use anyhow::Result;
use lcm_db::DbConfig;
use lcm_kafka::{bus_from_env, TOPIC_BULK_IMPORT};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::new("info"))
        .with(tracing_subscriber::fmt::layer())
        .init();

    let cfg = DbConfig::from_env();
    let pool = lcm_db::connect_pool(&cfg).await?;
    let bus = bus_from_env();
    let mut rx = bus.subscribe();
    tracing::info!(topic = TOPIC_BULK_IMPORT, "worker-bulk-import started");

    loop {
        match rx.recv().await {
            Ok(env) if env.topic == TOPIC_BULK_IMPORT => {
                tracing::info!(payload = %env.payload, "processing bulk import job");
                if let Some(job_id) = env.payload.get("jobId").and_then(|v| v.as_str()) {
                    let _ = sqlx::query(
                        "UPDATE bulk_import_jobs SET status = 'processing' WHERE id = $1",
                    )
                    .bind(job_id)
                    .execute(&pool)
                    .await;
                    // Full row processor ports from Python bulk_import runner in later strangler slice.
                    let _ = sqlx::query(
                        "UPDATE bulk_import_jobs SET status = 'completed' WHERE id = $1 AND status = 'processing'",
                    )
                    .bind(job_id)
                    .execute(&pool)
                    .await;
                }
            }
            Ok(_) => {}
            Err(tokio::sync::broadcast::error::RecvError::Lagged(n)) => {
                tracing::warn!(n, "bulk-import consumer lagged");
            }
            Err(_) => break,
        }
    }
    Ok(())
}
