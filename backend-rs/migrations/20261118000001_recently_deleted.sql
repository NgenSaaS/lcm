-- Undo after delete (UI/UX review UX-08 follow-up).
--
-- Deleting a client, enquiry, quotation or invoice still removes the rows exactly as before, so
-- every existing query, report, count and unique number behaves the same. In the same transaction
-- the API now keeps a snapshot of everything the delete removes (the record plus the rows that
-- cascade with it) and of the links it clears (ON DELETE SET NULL), so the record can be put back
-- for 30 days. Snapshots older than that are purged.
CREATE TABLE IF NOT EXISTS deleted_records (
    id           VARCHAR(64) PRIMARY KEY,
    tenant_id    VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    entity_type  VARCHAR(32) NOT NULL CHECK (entity_type IN ('client', 'enquiry', 'quotation', 'invoice')),
    entity_id    VARCHAR(64) NOT NULL,
    label        VARCHAR(255),
    -- {"rows": [{"table": "...", "rows": [...]}, ...] (parents first),
    --  "links": [{"table": "...", "column": "...", "pairs": [[id, value], ...]}, ...]}
    snapshot     JSONB NOT NULL,
    deleted_by   VARCHAR(64),
    deleted_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    restored_at  TIMESTAMPTZ,
    restored_by  VARCHAR(64)
);
CREATE INDEX IF NOT EXISTS ix_deleted_records_tenant_time ON deleted_records (tenant_id, deleted_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON deleted_records TO lcm_app;
ALTER TABLE deleted_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE deleted_records FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lcm_tenant_isolation ON deleted_records;
CREATE POLICY lcm_tenant_isolation ON deleted_records
    USING (tenant_id::text = current_setting('app.tenant_id', true))
    WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
