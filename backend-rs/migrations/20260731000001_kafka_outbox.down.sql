-- Reversible down for kafka_outbox
DROP INDEX IF EXISTS ix_kafka_outbox_unpublished;
DROP TABLE IF EXISTS kafka_outbox;
