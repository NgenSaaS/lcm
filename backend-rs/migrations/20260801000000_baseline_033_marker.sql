-- Baseline ownership marker (Alembic 033_carrier_intel).
-- Full schema dump is applied via Alembic/pg_dump on greenfield; sqlx owns additive changes after this.
-- See docs/rust-rewrite/migrations.md

CREATE TABLE IF NOT EXISTS schema_baseline_marker (
    id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    alembic_head TEXT NOT NULL DEFAULT '033_carrier_intel',
    owned_by TEXT NOT NULL DEFAULT 'sqlx',
    frozen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO schema_baseline_marker (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;

COMMENT ON TABLE schema_baseline_marker IS 'Marks Alembic freeze; further DDL via sqlx migrate only';
