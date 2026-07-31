//! Kafka producer/consumer abstraction.
//!
//! Default: logging + in-process broadcast (local/dev without librdkafka).
//! Set `KAFKA_BROKERS` and build with native rdkafka later for MSK.

use anyhow::Result;
use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tokio::sync::broadcast;
use tracing::info;

pub const TOPIC_BULK_IMPORT: &str = "lcm.bulk-import";
pub const TOPIC_WEBHOOKS: &str = "lcm.webhooks.outbound";
pub const TOPIC_ACCOUNTING: &str = "lcm.accounting.sync";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KafkaEnvelope {
    pub topic: String,
    pub key: Option<String>,
    pub payload: serde_json::Value,
}

#[async_trait]
pub trait EventPublisher: Send + Sync {
    async fn publish(&self, topic: &str, key: Option<&str>, payload: serde_json::Value) -> Result<()>;
}

#[async_trait]
pub trait EventConsumer: Send + Sync {
    async fn subscribe(&self, topics: &[&str]) -> Result<broadcast::Receiver<KafkaEnvelope>>;
}

#[derive(Clone)]
pub struct LocalBus {
    tx: broadcast::Sender<KafkaEnvelope>,
}

impl LocalBus {
    pub fn new(capacity: usize) -> Self {
        let (tx, _) = broadcast::channel(capacity);
        Self { tx }
    }

    pub fn subscribe(&self) -> broadcast::Receiver<KafkaEnvelope> {
        self.tx.subscribe()
    }
}

#[async_trait]
impl EventPublisher for LocalBus {
    async fn publish(&self, topic: &str, key: Option<&str>, payload: serde_json::Value) -> Result<()> {
        let env = KafkaEnvelope {
            topic: topic.to_string(),
            key: key.map(|s| s.to_string()),
            payload,
        };
        info!(topic = %topic, key = ?key, "kafka.publish");
        let _ = self.tx.send(env);
        Ok(())
    }
}

#[async_trait]
impl EventConsumer for LocalBus {
    async fn subscribe(&self, _topics: &[&str]) -> Result<broadcast::Receiver<KafkaEnvelope>> {
        Ok(self.tx.subscribe())
    }
}

pub fn bus_from_env() -> Arc<LocalBus> {
    let _brokers = std::env::var("KAFKA_BROKERS").unwrap_or_default();
    // Native MSK client can replace LocalBus when KAFKA_BROKERS is set and rdkafka is linked.
    Arc::new(LocalBus::new(1024))
}
