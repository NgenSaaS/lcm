use anyhow::Result;
use lcm_db::DbConfig;
use lcm_kafka::{bus_from_env, Bus, EventPublisher, TOPIC_ACCOUNTING};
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
    let bus = bus_from_env().await?;
    tracing::info!(topic = TOPIC_ACCOUNTING, "worker-accounting started");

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
        match &bus {
            Bus::Redis(rb) => {
                let msgs = rb
                    .read_group(TOPIC_ACCOUNTING, "accounting", "worker-1", 10)
                    .await
                    .unwrap_or_default();
                for (id, env) in msgs {
                    tracing::info!(payload = %env.payload, "accounting sync event");
                    let _ = rb.ack(TOPIC_ACCOUNTING, "accounting", &id).await;
                }
            }
            Bus::Local(_) => {
                tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            }
        }
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    }
}
