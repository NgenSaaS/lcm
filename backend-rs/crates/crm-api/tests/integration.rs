//! Integration tests (20% pyramid) — require Postgres + Redis.
//! Run: DATABASE_DIRECT_URL=... REDIS_URL=... cargo test -p crm-api --test integration -- --ignored
//! CI enables these against service containers.

#[tokio::test]
#[ignore = "needs DATABASE_DIRECT_URL + live Postgres"]
async fn migrate_runs_on_direct_url() {
    let cfg = lcm_db::DbConfig::from_env();
    lcm_db::migrate(&cfg)
        .await
        .expect("sqlx migrate via DIRECT_URL");
}

#[tokio::test]
#[ignore = "needs Redis"]
async fn redis_stream_publish_roundtrip() {
    let bus = lcm_kafka::bus_from_env().await.expect("bus");
    use lcm_kafka::{EventPublisher, TOPIC_BULK_IMPORT};
    bus.publish(
        TOPIC_BULK_IMPORT,
        Some("j1"),
        serde_json::json!({"jobId":"j1"}),
    )
    .await
    .expect("publish");
}
