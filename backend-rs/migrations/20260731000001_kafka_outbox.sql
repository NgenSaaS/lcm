-- Additive Rust-era migration only.
-- Baseline CRM schema (tables, RLS, v_* views, mv_rpt_*) remains owned by
-- Alembic through revision 033_carrier_intel until Python cutover.
-- After cutover: dump schema-at-033 into 0001 baseline and freeze Alembic.

CREATE TABLE IF NOT EXISTS kafka_outbox (
    id VARCHAR(64) PRIMARY KEY,
    topic VARCHAR(128) NOT NULL,
    partition_key VARCHAR(128),
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    published_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS ix_kafka_outbox_unpublished
    ON kafka_outbox (topic, created_at)
    WHERE published_at IS NULL;

COMMENT ON TABLE kafka_outbox IS 'Transactional outbox for Kafka publishers (bulk-import, webhooks, accounting)';
