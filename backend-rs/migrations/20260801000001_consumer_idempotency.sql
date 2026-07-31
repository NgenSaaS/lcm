CREATE TABLE IF NOT EXISTS consumer_idempotency (
    id VARCHAR(64) PRIMARY KEY,
    topic VARCHAR(128) NOT NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_consumer_idempotency_topic
    ON consumer_idempotency (topic, processed_at);
