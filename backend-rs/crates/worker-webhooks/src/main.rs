use anyhow::Result;
use lcm_kafka::{bus_from_env, TOPIC_WEBHOOKS};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::new("info"))
        .with(tracing_subscriber::fmt::layer())
        .init();

    let bus = bus_from_env();
    let mut rx = bus.subscribe();
    let http = reqwest::Client::new();
    tracing::info!(topic = TOPIC_WEBHOOKS, "worker-webhooks started");

    loop {
        match rx.recv().await {
            Ok(env) if env.topic == TOPIC_WEBHOOKS => {
                let url = env.payload.get("url").and_then(|v| v.as_str());
                let body = env.payload.get("body").cloned().unwrap_or(serde_json::json!({}));
                if let Some(url) = url {
                    match http.post(url).json(&body).send().await {
                        Ok(resp) => tracing::info!(status = %resp.status(), "webhook delivered"),
                        Err(e) => tracing::error!(error = %e, "webhook delivery failed"),
                    }
                }
            }
            Ok(_) => {}
            Err(tokio::sync::broadcast::error::RecvError::Lagged(n)) => {
                tracing::warn!(n, "webhooks consumer lagged");
            }
            Err(_) => break,
        }
    }
    Ok(())
}
