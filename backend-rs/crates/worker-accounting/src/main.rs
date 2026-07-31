use anyhow::Result;
use lcm_db::DbConfig;
use lcm_kafka::{bus_from_env, EventPublisher, TOPIC_ACCOUNTING};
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
    tracing::info!(topic = TOPIC_ACCOUNTING, "worker-accounting started");

    // Also poll outbox for rows not yet published (transactional outbox pattern).
    let pool2 = pool.clone();
    let bus2 = bus.clone();
    tokio::spawn(async move {
        loop {
            let rows = sqlx::query_as::<_, (String, serde_json::Value)>(
                r#"
                SELECT id, payload FROM kafka_outbox
                WHERE topic = $1 AND published_at IS NULL
                ORDER BY created_at ASC LIMIT 50
                "#,
            )
            .bind(TOPIC_ACCOUNTING)
            .fetch_all(&pool2)
            .await
            .unwrap_or_default();
            for (id, payload) in rows {
                if bus2
                    .publish(TOPIC_ACCOUNTING, Some(&id), payload)
                    .await
                    .is_ok()
                {
                    let _ = sqlx::query(
                        "UPDATE kafka_outbox SET published_at = NOW() WHERE id = $1",
                    )
                    .bind(&id)
                    .execute(&pool2)
                    .await;
                }
            }
            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
        }
    });

    loop {
        match rx.recv().await {
            Ok(env) if env.topic == TOPIC_ACCOUNTING => {
                tracing::info!(payload = %env.payload, "accounting sync event");
                // Adapter sync logic ports from Python accounting_sync worker.
            }
            Ok(_) => {}
            Err(tokio::sync::broadcast::error::RecvError::Lagged(n)) => {
                tracing::warn!(n, "accounting consumer lagged");
            }
            Err(_) => break,
        }
    }
    Ok(())
}
