-- Demo request RFP/proposal attachment path (extends audit_requests).
-- CREATE IF NOT EXISTS: greenfield CI has no Alembic baseline; prod already has this table from 031.
CREATE TABLE IF NOT EXISTS audit_requests (
    id VARCHAR(64) PRIMARY KEY,
    company_name TEXT NOT NULL,
    contact_name VARCHAR(255) NOT NULL,
    contact_email VARCHAR(320) NOT NULL,
    nda_accepted BOOLEAN NOT NULL DEFAULT FALSE,
    rfp_deadline VARCHAR(64),
    scope_note TEXT,
    status VARCHAR(32) NOT NULL DEFAULT 'pending',
    tenant_id VARCHAR(64),
    reject_reason TEXT,
    reviewed_at TIMESTAMPTZ,
    reviewed_by VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_audit_requests_email ON audit_requests (contact_email);
CREATE INDEX IF NOT EXISTS ix_audit_requests_status ON audit_requests (status);

ALTER TABLE audit_requests ADD COLUMN IF NOT EXISTS proposal_file_path TEXT;
ALTER TABLE audit_requests ADD COLUMN IF NOT EXISTS proposal_file_name TEXT;
