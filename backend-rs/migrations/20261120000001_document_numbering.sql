-- Server-side document numbering (enquiry, quotation, invoice).
-- Before this, numbers such as ENQ-000123-11/2026 came from a counter kept in each user's
-- browser, so two people could issue the same number and records created by the server (approved
-- drafts, auto-approval, document extraction) got none. One row per workspace and document type
-- holds the format (Settings → Document numbering) and the last number issued; the row is locked
-- while a number is taken, so concurrent saves cannot get the same one.
CREATE TABLE IF NOT EXISTS document_numbering (
    tenant_id     VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    module        VARCHAR(16) NOT NULL CHECK (module IN ('enquiry', 'quotation', 'invoice')),
    prefix        VARCHAR(24) NOT NULL DEFAULT '',
    suffix        VARCHAR(24) NOT NULL DEFAULT '',
    digits        SMALLINT NOT NULL DEFAULT 6 CHECK (digits BETWEEN 1 AND 12),
    append_date   BOOLEAN NOT NULL DEFAULT TRUE,
    date_pattern  VARCHAR(16) NOT NULL DEFAULT 'MM/YYYY'
                  CHECK (date_pattern IN ('MM/YYYY', 'DD/YYYY', 'DD/MM/YYYY', 'YYYY-MM', 'YYYY')),
    separator     VARCHAR(3) NOT NULL DEFAULT '-',
    time_zone     VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
    last_value    BIGINT NOT NULL DEFAULT 0 CHECK (last_value >= 0),
    updated_by    VARCHAR(64),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, module)
);

GRANT SELECT, INSERT, UPDATE ON document_numbering TO lcm_app;
ALTER TABLE document_numbering ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_numbering FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lcm_tenant_isolation ON document_numbering;
CREATE POLICY lcm_tenant_isolation ON document_numbering
    USING (tenant_id::text = current_setting('app.tenant_id', true))
    WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
