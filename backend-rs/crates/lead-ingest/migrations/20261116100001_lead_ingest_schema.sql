-- lead-ingest service schema (ADR-0003). Owned by the lead-ingest service only; the CRM never
-- reads or writes it. All objects are schema-qualified so the service can share a cluster (or a
-- database) with the CRM, or run on its own database via LEAD_INGEST_DATABASE_URL.
--
-- PII note: raw payloads and bodies are retained for audit/re-processing; purge with the
-- retention job (LEAD_INGEST_RETENTION_DAYS, default 180).

CREATE SCHEMA IF NOT EXISTS lead_ingest;

CREATE TABLE IF NOT EXISTS lead_ingest.inbound_messages (
    id                     VARCHAR(40) PRIMARY KEY,
    provider               VARCHAR(32) NOT NULL,
    provider_message_id    VARCHAR(255) NOT NULL,
    channel                VARCHAR(16) NOT NULL CHECK (channel IN ('email', 'whatsapp', 'sms')),
    recipient              VARCHAR(320) NOT NULL,
    sender                 VARCHAR(320) NOT NULL,
    sender_display_name    VARCHAR(255),
    subject                TEXT,
    body_text              TEXT NOT NULL DEFAULT '',
    body_sha256            CHAR(64) NOT NULL,
    thread_id              VARCHAR(512),
    conversation_key       VARCHAR(512) NOT NULL,
    received_at            TIMESTAMPTZ NOT NULL,
    raw_payload            JSONB,
    status                 VARCHAR(40) NOT NULL DEFAULT 'RECEIVED',
    status_reason          TEXT,
    tenant_id              VARCHAR(64),
    branch_id              VARCHAR(64),
    sales_user_id          VARCHAR(64),
    sales_channel_id       VARCHAR(64),
    client_id              VARCHAR(64),
    contact_identifier_id  VARCHAR(64),
    classification         VARCHAR(40),
    crm_draft_id           VARCHAR(64),
    crm_enquiry_id         VARCHAR(64),
    created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_li_provider_message UNIQUE (provider, provider_message_id),
    CONSTRAINT ck_li_status CHECK (status IN (
        'RECEIVED', 'PROCESSING', 'CHANNEL_VERIFICATION', 'REJECTED_UNKNOWN_RECIPIENT',
        'REJECTED_NOT_MONITORED', 'REJECTED_UNKNOWN_SENDER', 'REJECTED_INACTIVE_CLIENT',
        'REJECTED_INVALID', 'IGNORED', 'DRAFT_CREATED', 'DUPLICATE', 'FOLLOW_UP_LINKED',
        'NEEDS_REVIEW', 'FAILED'))
);
CREATE INDEX IF NOT EXISTS ix_li_messages_conversation ON lead_ingest.inbound_messages (conversation_key, received_at);
CREATE INDEX IF NOT EXISTS ix_li_messages_body ON lead_ingest.inbound_messages (sender, body_sha256, received_at);
CREATE INDEX IF NOT EXISTS ix_li_messages_tenant ON lead_ingest.inbound_messages (tenant_id, received_at DESC);
CREATE INDEX IF NOT EXISTS ix_li_messages_status ON lead_ingest.inbound_messages (status, received_at DESC);

CREATE TABLE IF NOT EXISTS lead_ingest.message_attachments (
    id            VARCHAR(40) PRIMARY KEY,
    message_id    VARCHAR(40) NOT NULL REFERENCES lead_ingest.inbound_messages(id) ON DELETE CASCADE,
    filename      VARCHAR(512),
    content_type  VARCHAR(255),
    size_bytes    BIGINT,
    provider_ref  TEXT,             -- e.g. Brevo DownloadToken / Exotel media URL (never fetched unvalidated)
    sha256        CHAR(64),
    scan_status   VARCHAR(20) NOT NULL DEFAULT 'pending'
                  CHECK (scan_status IN ('pending', 'clean', 'infected', 'rejected_type', 'too_large', 'scan_unavailable')),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_li_attachments_message ON lead_ingest.message_attachments (message_id);

-- Transactional job queue (written in the same transaction as the message).
CREATE TABLE IF NOT EXISTS lead_ingest.message_processing_jobs (
    id               VARCHAR(40) PRIMARY KEY,
    message_id       VARCHAR(40) NOT NULL UNIQUE REFERENCES lead_ingest.inbound_messages(id) ON DELETE CASCADE,
    status           VARCHAR(16) NOT NULL DEFAULT 'queued'
                     CHECK (status IN ('queued', 'running', 'done', 'dead')),
    attempts         INTEGER NOT NULL DEFAULT 0,
    max_attempts     INTEGER NOT NULL DEFAULT 6,
    next_attempt_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    locked_until     TIMESTAMPTZ,
    locked_by        VARCHAR(128),
    last_error       TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_li_jobs_due ON lead_ingest.message_processing_jobs (next_attempt_at)
    WHERE status IN ('queued', 'running');

CREATE TABLE IF NOT EXISTS lead_ingest.message_classifications (
    id              VARCHAR(40) PRIMARY KEY,
    message_id      VARCHAR(40) NOT NULL REFERENCES lead_ingest.inbound_messages(id) ON DELETE CASCADE,
    llm_provider    VARCHAR(16) NOT NULL,
    model           VARCHAR(80) NOT NULL,
    prompt_version  VARCHAR(16) NOT NULL,
    classification  VARCHAR(40) NOT NULL,
    confidence      NUMERIC(4, 3) NOT NULL,
    rationale       TEXT,
    injection_suspected BOOLEAN NOT NULL DEFAULT false,
    latency_ms      INTEGER,
    input_tokens    INTEGER,
    output_tokens   INTEGER,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_li_classifications_message ON lead_ingest.message_classifications (message_id);

CREATE TABLE IF NOT EXISTS lead_ingest.extracted_enquiry_data (
    id                VARCHAR(40) PRIMARY KEY,
    message_id        VARCHAR(40) NOT NULL REFERENCES lead_ingest.inbound_messages(id) ON DELETE CASCADE,
    extracted         JSONB NOT NULL,
    field_confidence  JSONB,
    ungrounded_fields TEXT[] NOT NULL DEFAULT '{}',   -- values the model produced that are not in the message (dropped)
    missing_fields    TEXT[] NOT NULL DEFAULT '{}',
    referenced_refs   TEXT[] NOT NULL DEFAULT '{}',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_li_extracted_message ON lead_ingest.extracted_enquiry_data (message_id);

CREATE TABLE IF NOT EXISTS lead_ingest.duplicate_detection_records (
    id                  VARCHAR(40) PRIMARY KEY,
    message_id          VARCHAR(40) NOT NULL REFERENCES lead_ingest.inbound_messages(id) ON DELETE CASCADE,
    tenant_id           VARCHAR(64),
    client_id           VARCHAR(64),
    method              VARCHAR(24) NOT NULL CHECK (method IN ('same_body', 'conversation', 'shipment_fingerprint')),
    fingerprint         VARCHAR(128),
    matched_message_id  VARCHAR(40),
    matched_draft_id    VARCHAR(64),
    score               NUMERIC(4, 3),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lead_ingest.notification_logs (
    id          VARCHAR(40) PRIMARY KEY,
    message_id  VARCHAR(40) REFERENCES lead_ingest.inbound_messages(id) ON DELETE CASCADE,
    tenant_id   VARCHAR(64),
    target      VARCHAR(320),
    kind        VARCHAR(40) NOT NULL,     -- crm_draft_submitted | crm_followup_submitted | ...
    status      VARCHAR(16) NOT NULL CHECK (status IN ('sent', 'failed', 'skipped')),
    detail      JSONB,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lead_ingest.audit_logs (
    id          VARCHAR(40) PRIMARY KEY,
    message_id  VARCHAR(40) REFERENCES lead_ingest.inbound_messages(id) ON DELETE CASCADE,
    tenant_id   VARCHAR(64),
    action      VARCHAR(48) NOT NULL,
    detail      JSONB,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_li_audit_message ON lead_ingest.audit_logs (message_id, created_at);

-- Dead-letter queue: jobs that exhausted retries or failed permanently.
CREATE TABLE IF NOT EXISTS lead_ingest.failed_processing_jobs (
    id           VARCHAR(40) PRIMARY KEY,
    job_id       VARCHAR(40) NOT NULL,
    message_id   VARCHAR(40) NOT NULL REFERENCES lead_ingest.inbound_messages(id) ON DELETE CASCADE,
    attempts     INTEGER NOT NULL,
    error        TEXT NOT NULL,
    failed_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    requeued_at  TIMESTAMPTZ,
    requeued_by  VARCHAR(128)
);
CREATE INDEX IF NOT EXISTS ix_li_failed_open ON lead_ingest.failed_processing_jobs (failed_at DESC) WHERE requeued_at IS NULL;
