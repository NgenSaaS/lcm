//! Cross-process event bus via Redis Streams (+ local fallback).

use anyhow::Result;
use async_trait::async_trait;
use redis::aio::ConnectionManager;
use redis::streams::{StreamReadOptions, StreamReadReply};
use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tokio::sync::broadcast;
use tracing::info;

fn redis_value_to_string(v: &redis::Value) -> String {
    match v {
        redis::Value::BulkString(b) => String::from_utf8_lossy(b).to_string(),
        redis::Value::SimpleString(s) => s.clone(),
        redis::Value::Int(i) => i.to_string(),
        redis::Value::Nil => String::new(),
        _ => String::new(),
    }
}

pub const TOPIC_BULK_IMPORT: &str = "lcm.bulk-import";
pub const TOPIC_WEBHOOKS: &str = "lcm.webhooks.outbound";
pub const TOPIC_ACCOUNTING: &str = "lcm.accounting.sync";
pub const TOPIC_INBOUND: &str = "lcm.inbound.parse";
pub const TOPIC_DOC_EXTRACT: &str = "lcm.doc-extract";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KafkaEnvelope {
    pub topic: String,
    pub key: Option<String>,
    pub payload: serde_json::Value,
}

#[async_trait]
pub trait EventPublisher: Send + Sync {
    async fn publish(
        &self,
        topic: &str,
        key: Option<&str>,
        payload: serde_json::Value,
    ) -> Result<()>;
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
    async fn publish(
        &self,
        topic: &str,
        key: Option<&str>,
        payload: serde_json::Value,
    ) -> Result<()> {
        let env = KafkaEnvelope {
            topic: topic.to_string(),
            key: key.map(|s| s.to_string()),
            payload,
        };
        info!(topic = %topic, key = ?key, "bus.local.publish");
        let _ = self.tx.send(env);
        Ok(())
    }
}

#[derive(Clone)]
pub struct RedisStreamBus {
    redis: ConnectionManager,
    local: LocalBus,
    kafka_brokers: String,
}

impl RedisStreamBus {
    pub fn new(redis: ConnectionManager) -> Self {
        Self {
            redis,
            local: LocalBus::new(1024),
            kafka_brokers: std::env::var("KAFKA_BROKERS").unwrap_or_default(),
        }
    }

    pub fn subscribe_local(&self) -> broadcast::Receiver<KafkaEnvelope> {
        self.local.subscribe()
    }

    pub async fn read_group(
        &self,
        topic: &str,
        group: &str,
        consumer: &str,
        count: usize,
    ) -> Result<Vec<(String, KafkaEnvelope)>> {
        let mut redis = self.redis.clone();
        let stream = format!("stream:{topic}");
        let _: Result<(), _> = redis::cmd("XGROUP")
            .arg("CREATE")
            .arg(&stream)
            .arg(group)
            .arg("0")
            .arg("MKSTREAM")
            .query_async(&mut redis)
            .await;

        let opts = StreamReadOptions::default()
            .group(group, consumer)
            .count(count)
            .block(1000);
        let reply: StreamReadReply = redis
            .xread_options(&[&stream], &[">"], &opts)
            .await
            .unwrap_or(StreamReadReply { keys: vec![] });

        let mut out = Vec::new();
        for key in reply.keys {
            for id in key.ids {
                let payload_s = id
                    .map
                    .get("payload")
                    .map(redis_value_to_string)
                    .unwrap_or_default();
                let key_s = id
                    .map
                    .get("key")
                    .map(redis_value_to_string)
                    .filter(|s| !s.is_empty());
                let payload =
                    serde_json::from_str(&payload_s).unwrap_or_else(|_| serde_json::json!({}));
                out.push((
                    id.id,
                    KafkaEnvelope {
                        topic: topic.to_string(),
                        key: key_s,
                        payload,
                    },
                ));
            }
        }
        Ok(out)
    }

    pub async fn ack(&self, topic: &str, group: &str, id: &str) -> Result<()> {
        let mut redis = self.redis.clone();
        let stream = format!("stream:{topic}");
        let _: i64 = redis::cmd("XACK")
            .arg(&stream)
            .arg(group)
            .arg(id)
            .query_async(&mut redis)
            .await?;
        Ok(())
    }
}

#[async_trait]
impl EventPublisher for RedisStreamBus {
    async fn publish(
        &self,
        topic: &str,
        key: Option<&str>,
        payload: serde_json::Value,
    ) -> Result<()> {
        let _ = self.local.publish(topic, key, payload.clone()).await;
        let mut redis = self.redis.clone();
        let stream = format!("stream:{topic}");
        let payload_s = payload.to_string();
        let _: String = redis::cmd("XADD")
            .arg(&stream)
            .arg("*")
            .arg("payload")
            .arg(&payload_s)
            .arg("key")
            .arg(key.unwrap_or(""))
            .query_async(&mut redis)
            .await?;
        if !self.kafka_brokers.is_empty() {
            info!(
                topic = %topic,
                brokers = %self.kafka_brokers,
                "event published to redis stream (MSK topic name preserved)"
            );
        }
        Ok(())
    }
}

#[derive(Clone)]
pub enum Bus {
    Local(Arc<LocalBus>),
    Redis(Arc<RedisStreamBus>),
}

impl Bus {
    pub fn local_subscribe(&self) -> Option<broadcast::Receiver<KafkaEnvelope>> {
        match self {
            Bus::Local(b) => Some(b.subscribe()),
            Bus::Redis(b) => Some(b.subscribe_local()),
        }
    }
}

#[async_trait]
impl EventPublisher for Bus {
    async fn publish(
        &self,
        topic: &str,
        key: Option<&str>,
        payload: serde_json::Value,
    ) -> Result<()> {
        match self {
            Bus::Local(b) => b.publish(topic, key, payload).await,
            Bus::Redis(b) => b.publish(topic, key, payload).await,
        }
    }
}

pub async fn bus_from_env() -> Result<Bus> {
    if let Ok(url) = std::env::var("REDIS_URL") {
        if !url.is_empty() {
            let client = redis::Client::open(url)?;
            let mgr = ConnectionManager::new(client).await?;
            return Ok(Bus::Redis(Arc::new(RedisStreamBus::new(mgr))));
        }
    }
    Ok(Bus::Local(Arc::new(LocalBus::new(1024))))
}

pub fn bus_from_env_local() -> Arc<LocalBus> {
    Arc::new(LocalBus::new(1024))
}
