//! Async deep-parse worker for inbound webhooks (`lcm.inbound.parse`).

use anyhow::Result;
use lcm_db::DbConfig;
use lcm_inbound::{claim_and_parse_message, mark_parse_failed};
use lcm_kafka::{bus_from_env, Bus, TOPIC_INBOUND};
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
    let db = lcm_db::connect_pool(&cfg).await?;
    let bus = bus_from_env().await?;
    tracing::info!(topic = TOPIC_INBOUND, "worker-inbound started");

    loop {
        match &bus {
            Bus::Redis(rb) => {
                let msgs = rb
                    .read_group(TOPIC_INBOUND, "inbound-parse", "worker-1", 10)
                    .await
                    .unwrap_or_default();
                for (id, env) in msgs {
                    let inbound_id = env
                        .payload
                        .get("inboundId")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    if !inbound_id.is_empty() {
                        match claim_and_parse_message(&db, &inbound_id).await {
                            Ok(Some(draft_id)) => {
                                tracing::info!(%inbound_id, %draft_id, "inbound parsed by worker")
                            }
                            Ok(None) => tracing::debug!(
                                %inbound_id,
                                "inbound already claimed (api spawn likely won)"
                            ),
                            Err(e) => {
                                tracing::error!(%inbound_id, error = %e, "worker parse failed");
                                let _ = mark_parse_failed(&db, &inbound_id, &e.to_string()).await;
                            }
                        }
                    }
                    let _ = rb.ack(TOPIC_INBOUND, "inbound-parse", &id).await;
                }
            }
            Bus::Local(_) => {
                // API process spawns parse tasks when LocalBus is used.
                tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            }
        }
        tokio::time::sleep(std::time::Duration::from_millis(150)).await;
    }
}
