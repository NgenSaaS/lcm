use anyhow::Result;
use lcm_kafka::{bus_from_env, Bus, TOPIC_WEBHOOKS};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::new("info"))
        .with(tracing_subscriber::fmt::layer())
        .init();

    let bus = bus_from_env().await?;
    let http = reqwest::Client::new();
    tracing::info!(topic = TOPIC_WEBHOOKS, "worker-webhooks started");

    loop {
        match &bus {
            Bus::Redis(rb) => {
                let msgs = rb
                    .read_group(TOPIC_WEBHOOKS, "webhooks", "worker-1", 10)
                    .await
                    .unwrap_or_default();
                for (id, env) in msgs {
                    let url = env.payload.get("url").and_then(|v| v.as_str());
                    let body = env
                        .payload
                        .get("body")
                        .cloned()
                        .unwrap_or(serde_json::json!({}));
                    if let Some(url) = url {
                        match http.post(url).json(&body).send().await {
                            Ok(resp) => {
                                tracing::info!(status = %resp.status(), "webhook delivered")
                            }
                            Err(e) => tracing::error!(error = %e, "webhook delivery failed"),
                        }
                    }
                    let _ = rb.ack(TOPIC_WEBHOOKS, "webhooks", &id).await;
                }
            }
            Bus::Local(_) => {
                tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            }
        }
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    }
}
