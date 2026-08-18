-- AI document ingestion: batch job extras + per-file rows (staff verify-then-commit).

ALTER TABLE doc_extract_jobs
    ADD COLUMN IF NOT EXISTS storage_dir TEXT,
    ADD COLUMN IF NOT EXISTS file_count INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS progress_percent INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS enquiry_id VARCHAR(64),
    ADD COLUMN IF NOT EXISTS reviewed_by_user_id VARCHAR(64);

CREATE TABLE IF NOT EXISTS doc_extract_files (
    id VARCHAR(64) PRIMARY KEY,
    job_id VARCHAR(64) NOT NULL REFERENCES doc_extract_jobs(id) ON DELETE CASCADE,
    tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    filename VARCHAR(512) NOT NULL,
    content_type VARCHAR(128),
    source_path TEXT NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'pending',
    document_type VARCHAR(64),
    extractor VARCHAR(32),
    result_json JSONB,
    confidence_json JSONB,
    error TEXT,
    byte_size BIGINT,
    enquiry_id VARCHAR(64) REFERENCES enquiries(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS ix_doc_extract_files_job_id
    ON doc_extract_files (job_id);
CREATE INDEX IF NOT EXISTS ix_doc_extract_files_tenant_id
    ON doc_extract_files (tenant_id);
CREATE INDEX IF NOT EXISTS ix_doc_extract_jobs_status
    ON doc_extract_jobs (tenant_id, status, created_at DESC);

ALTER TABLE doc_extract_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE doc_extract_files FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS doc_extract_files_tenant_isolation ON doc_extract_files;
CREATE POLICY doc_extract_files_tenant_isolation ON doc_extract_files
    USING (
        (current_setting('app.tenant_id'::text, true) = ''::text)
        OR ((tenant_id)::text = current_setting('app.tenant_id'::text, true))
    )
    WITH CHECK (
        (current_setting('app.tenant_id'::text, true) = ''::text)
        OR ((tenant_id)::text = current_setting('app.tenant_id'::text, true))
        OR (current_setting('app.tenant_id'::text, true) IS NULL)
        OR ((tenant_id IS NULL) AND (current_setting('app.tenant_id'::text, true) = '__platform__'::text))
    );

COMMENT ON TABLE doc_extract_files IS
    'Per-document extract results for AI ingest; production enquiries are written only on explicit commit';
COMMENT ON COLUMN doc_extract_jobs.storage_dir IS
    'Tenant-prefixed directory holding original uploads for this batch';
