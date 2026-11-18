-- ADR-0003: AI-assisted multi-channel enquiry automation — CRM-owned data.
--
-- The Freight CRM stays the source of truth for branches, sales members, their registered
-- communication channels, client contact identifiers, enquiry drafts, approval policy and
-- in-app notifications. The lead-ingest microservice owns raw message processing data in its own
-- schema and talks to the CRM only through the signed internal API (/internal/v1/*).

-- ── Branches (multi-branch organisations) ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS branches (
    id          VARCHAR(64) PRIMARY KEY,
    tenant_id   VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name        VARCHAR(255) NOT NULL,
    code        VARCHAR(32),
    timezone    VARCHAR(64) NOT NULL DEFAULT 'UTC',
    active      BOOLEAN NOT NULL DEFAULT true,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_branch_code UNIQUE (tenant_id, code)
);
CREATE INDEX IF NOT EXISTS ix_branches_tenant ON branches (tenant_id);

ALTER TABLE users ADD COLUMN IF NOT EXISTS branch_id VARCHAR(64) REFERENCES branches(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS ix_users_branch ON users (branch_id) WHERE branch_id IS NOT NULL;

-- ── Sales member communication channels ────────────────────────────────────────────────────────
-- identifier is normalised: lower-case e-mail address, or E.164 phone number (+<digits>).
CREATE TABLE IF NOT EXISTS sales_channels (
    id                       VARCHAR(64) PRIMARY KEY,
    tenant_id                VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id                  VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    channel                  VARCHAR(16) NOT NULL CHECK (channel IN ('email', 'whatsapp', 'sms')),
    identifier               VARCHAR(320) NOT NULL,
    is_primary               BOOLEAN NOT NULL DEFAULT false,
    provider                 VARCHAR(32) NOT NULL,            -- brevo | exotel | gmail | m365 | ...
    provider_account_ref     VARCHAR(255),                    -- e.g. WhatsApp Business account / Exotel SID
    auth_status              VARCHAR(16) NOT NULL DEFAULT 'not_required'
                             CHECK (auth_status IN ('not_required', 'pending', 'connected', 'expired', 'revoked')),
    verification_status      VARCHAR(16) NOT NULL DEFAULT 'pending'
                             CHECK (verification_status IN ('pending', 'verified', 'failed')),
    verification_code_hash   VARCHAR(128),
    verification_expires_at  TIMESTAMPTZ,
    verification_attempts    INTEGER NOT NULL DEFAULT 0,
    verified_at              TIMESTAMPTZ,
    monitoring_enabled       BOOLEAN NOT NULL DEFAULT false,  -- true only after verification
    active                   BOOLEAN NOT NULL DEFAULT true,
    created_by               VARCHAR(64),
    created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deactivated_at           TIMESTAMPTZ,
    CONSTRAINT ck_monitoring_requires_verification
        CHECK (NOT monitoring_enabled OR verification_status = 'verified')
);
-- One active owner per receiving identifier across ALL tenants: prevents another tenant or user
-- from claiming someone else's number/inbox (unauthorised channel association).
CREATE UNIQUE INDEX IF NOT EXISTS uq_sales_channel_identifier_active
    ON sales_channels (channel, identifier) WHERE active;
CREATE INDEX IF NOT EXISTS ix_sales_channels_user ON sales_channels (tenant_id, user_id);

CREATE TABLE IF NOT EXISTS sales_channel_events (
    id             VARCHAR(64) PRIMARY KEY,
    tenant_id      VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    channel_id     VARCHAR(64) NOT NULL REFERENCES sales_channels(id) ON DELETE CASCADE,
    action         VARCHAR(32) NOT NULL,   -- registered | verification_sent | verified | verify_failed | activated | deactivated | updated
    actor_user_id  VARCHAR(64),
    detail         JSONB,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_sales_channel_events_channel ON sales_channel_events (channel_id, created_at DESC);

-- ── Client contact identifiers (who may send enquiries on behalf of a client) ───────────────────
CREATE TABLE IF NOT EXISTS client_contact_identifiers (
    id            VARCHAR(64) PRIMARY KEY,
    tenant_id     VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    client_id     VARCHAR(64) NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    contact_name  VARCHAR(255),
    kind          VARCHAR(16) NOT NULL CHECK (kind IN ('email', 'phone', 'whatsapp')),
    identifier    VARCHAR(320) NOT NULL,
    verified      BOOLEAN NOT NULL DEFAULT false,
    active        BOOLEAN NOT NULL DEFAULT true,
    source        VARCHAR(32) NOT NULL DEFAULT 'manual',   -- manual | client_record | import
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_client_contact_identifier UNIQUE (tenant_id, kind, identifier)
);
CREATE INDEX IF NOT EXISTS ix_client_contact_identifiers_client ON client_contact_identifiers (tenant_id, client_id);

-- Backfill from existing client records (e-mail, contact e-mail, phone, alternate phone).
INSERT INTO client_contact_identifiers (id, tenant_id, client_id, contact_name, kind, identifier, source)
SELECT 'cci_' || md5(c.tenant_id || ':' || c.id || ':' || v.kind || ':' || v.ident),
       c.tenant_id, c.id, v.contact_name, v.kind, v.ident, 'client_record'
FROM clients c
CROSS JOIN LATERAL (
    VALUES
        ('email', lower(trim(c.email)), c.client_name),
        ('email', lower(trim(c.contact_person_email)), c.contact_person_name),
        ('phone', '+' || regexp_replace(coalesce(c.phone, ''), '[^0-9]', '', 'g'), c.client_name),
        ('phone', '+' || regexp_replace(coalesce(c.alternate_phone, ''), '[^0-9]', '', 'g'), c.client_name)
) AS v(kind, ident, contact_name)
WHERE c.tenant_id IS NOT NULL
  AND v.ident IS NOT NULL
  AND ((v.kind = 'email' AND v.ident LIKE '%_@_%.%')
       OR (v.kind = 'phone' AND length(v.ident) BETWEEN 9 AND 16))
ON CONFLICT (tenant_id, kind, identifier) DO NOTHING;

-- ── Enquiry drafts: lifecycle, provenance, extraction, concurrency ──────────────────────────────
ALTER TABLE enquiry_drafts
    ADD COLUMN IF NOT EXISTS sales_user_id        VARCHAR(64) REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS branch_id            VARCHAR(64) REFERENCES branches(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS client_id            VARCHAR(64) REFERENCES clients(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS contact_identifier_id VARCHAR(64) REFERENCES client_contact_identifiers(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS channel              VARCHAR(16),
    ADD COLUMN IF NOT EXISTS source_ref           VARCHAR(128),      -- lead-ingest message id (idempotency key)
    ADD COLUMN IF NOT EXISTS conversation_key     VARCHAR(255),
    ADD COLUMN IF NOT EXISTS classification       VARCHAR(40),
    ADD COLUMN IF NOT EXISTS confidence           NUMERIC(4, 3),
    ADD COLUMN IF NOT EXISTS field_confidence     JSONB,
    ADD COLUMN IF NOT EXISTS missing_fields       TEXT[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS extracted_json       JSONB,
    ADD COLUMN IF NOT EXISTS duplicate_of_draft_id VARCHAR(64) REFERENCES enquiry_drafts(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS linked_enquiry_id    VARCHAR(64) REFERENCES enquiries(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS reviewed_at          TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS approved_at          TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS approval_mode        VARCHAR(8) CHECK (approval_mode IN ('manual', 'auto')),
    ADD COLUMN IF NOT EXISTS manual_touch         BOOLEAN NOT NULL DEFAULT false, -- any human edit/action
    ADD COLUMN IF NOT EXISTS version              INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Legacy lower-case statuses → lifecycle vocabulary.
UPDATE enquiry_drafts SET status = CASE status
        WHEN 'pending'  THEN 'PENDING_REVIEW'
        WHEN 'accepted' THEN 'APPROVED'
        WHEN 'rejected' THEN 'REJECTED'
        ELSE upper(status) END
WHERE status <> upper(status) OR status IN ('pending', 'accepted', 'rejected');
ALTER TABLE enquiry_drafts ALTER COLUMN status SET DEFAULT 'PENDING_REVIEW';
ALTER TABLE enquiry_drafts DROP CONSTRAINT IF EXISTS ck_enquiry_draft_status;
ALTER TABLE enquiry_drafts ADD CONSTRAINT ck_enquiry_draft_status CHECK (status IN (
    'PENDING_REVIEW', 'NEEDS_CLARIFICATION', 'APPROVED', 'AUTO_APPROVED', 'REJECTED', 'DUPLICATE'));

CREATE UNIQUE INDEX IF NOT EXISTS uq_enquiry_drafts_source_ref
    ON enquiry_drafts (tenant_id, source_ref) WHERE source_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_enquiry_drafts_inbox
    ON enquiry_drafts (tenant_id, sales_user_id, status, created_at);

CREATE TABLE IF NOT EXISTS enquiry_draft_events (
    id             VARCHAR(64) PRIMARY KEY,
    tenant_id      VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    draft_id       VARCHAR(64) NOT NULL REFERENCES enquiry_drafts(id) ON DELETE CASCADE,
    action         VARCHAR(32) NOT NULL,  -- created | edited | approved | auto_approved | rejected | clarification_requested | duplicate | auto_skipped
    from_status    VARCHAR(32),
    to_status      VARCHAR(32),
    actor_user_id  VARCHAR(64),
    actor_kind     VARCHAR(16) NOT NULL DEFAULT 'user' CHECK (actor_kind IN ('user', 'system', 'service')),
    detail         JSONB,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_enquiry_draft_events_draft ON enquiry_draft_events (draft_id, created_at);

-- Follow-up messages attached to an existing enquiry (no new enquiry is created).
CREATE TABLE IF NOT EXISTS enquiry_activities (
    id             VARCHAR(64) PRIMARY KEY,
    tenant_id      VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    enquiry_id     VARCHAR(64) NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
    kind           VARCHAR(32) NOT NULL,       -- inbound_followup | rate_negotiation | status_request | note
    channel        VARCHAR(16),
    source_ref     VARCHAR(128),
    summary        TEXT,
    detail         JSONB,
    actor_user_id  VARCHAR(64),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_enquiry_activities_source_ref
    ON enquiry_activities (tenant_id, source_ref) WHERE source_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_enquiry_activities_enquiry ON enquiry_activities (enquiry_id, created_at DESC);

-- ── Threshold-based auto-approval policy (Sales member > Branch > Global) ──────────────────────
CREATE TABLE IF NOT EXISTS auto_approval_policies (
    id                        VARCHAR(64) PRIMARY KEY,
    tenant_id                 VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    scope                     VARCHAR(8) NOT NULL CHECK (scope IN ('global', 'branch', 'user')),
    branch_id                 VARCHAR(64) REFERENCES branches(id) ON DELETE CASCADE,
    user_id                   VARCHAR(64) REFERENCES users(id) ON DELETE CASCADE,
    enabled                   BOOLEAN NOT NULL DEFAULT false,
    pending_threshold         INTEGER NOT NULL DEFAULT 10 CHECK (pending_threshold >= 0),
    min_confidence            NUMERIC(4, 3) NOT NULL DEFAULT 0.850 CHECK (min_confidence BETWEEN 0 AND 1),
    require_mandatory_fields  BOOLEAN NOT NULL DEFAULT true,
    eligible_categories       TEXT[] NOT NULL DEFAULT ARRAY['NEW_FREIGHT_ENQUIRY', 'QUOTATION_REQUEST'],
    grace_period_minutes      INTEGER NOT NULL DEFAULT 15 CHECK (grace_period_minutes >= 0),
    max_batch_size            INTEGER NOT NULL DEFAULT 25 CHECK (max_batch_size > 0),
    max_approvals_per_run     INTEGER NOT NULL DEFAULT 50 CHECK (max_approvals_per_run > 0),
    run_interval_seconds      INTEGER NOT NULL DEFAULT 300 CHECK (run_interval_seconds >= 30),
    max_retries               INTEGER NOT NULL DEFAULT 3 CHECK (max_retries >= 0),
    updated_by                VARCHAR(64),
    created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_policy_scope_target CHECK (
        (scope = 'global' AND branch_id IS NULL AND user_id IS NULL) OR
        (scope = 'branch' AND branch_id IS NOT NULL AND user_id IS NULL) OR
        (scope = 'user'   AND user_id IS NOT NULL AND branch_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_policy_global ON auto_approval_policies (tenant_id) WHERE scope = 'global';
CREATE UNIQUE INDEX IF NOT EXISTS uq_policy_branch ON auto_approval_policies (tenant_id, branch_id) WHERE scope = 'branch';
CREATE UNIQUE INDEX IF NOT EXISTS uq_policy_user   ON auto_approval_policies (tenant_id, user_id) WHERE scope = 'user';

CREATE TABLE IF NOT EXISTS auto_approval_runs (
    id                 VARCHAR(64) PRIMARY KEY,
    tenant_id          VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    sales_user_id      VARCHAR(64) NOT NULL,
    policy_id          VARCHAR(64),
    policy_scope       VARCHAR(8),
    pending_eligible   INTEGER NOT NULL,
    threshold          INTEGER NOT NULL,
    approved_count     INTEGER NOT NULL DEFAULT 0,
    skipped            JSONB,                  -- [{draftId, reason}]
    status             VARCHAR(16) NOT NULL CHECK (status IN ('completed', 'not_triggered', 'failed')),
    error              TEXT,
    started_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at        TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ix_auto_approval_runs_user ON auto_approval_runs (tenant_id, sales_user_id, started_at DESC);

-- ── In-app notifications ────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS user_notifications (
    id          VARCHAR(64) PRIMARY KEY,
    tenant_id   VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id     VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind        VARCHAR(40) NOT NULL,
    title       VARCHAR(255) NOT NULL,
    body        TEXT,
    link        VARCHAR(512),
    ref_type    VARCHAR(32),
    ref_id      VARCHAR(64),
    read_at     TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_user_notifications_unread
    ON user_notifications (tenant_id, user_id, created_at DESC) WHERE read_at IS NULL;

-- ── Grants + fail-closed RLS for every tenant table that does not have it yet (ADR-0002) ─────────
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO lcm_app;

DO $$
DECLARE
    t record;
BEGIN
    FOR t IN
        SELECT c.table_name
        FROM information_schema.columns c
        JOIN information_schema.tables tb
          ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name
        WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id' AND tb.table_type = 'BASE TABLE'
          AND NOT EXISTS (SELECT 1 FROM pg_policies p
                          WHERE p.schemaname = 'public' AND p.tablename = c.table_name
                            AND p.policyname = 'lcm_tenant_isolation')
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.table_name);
        EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t.table_name);
        EXECUTE format(
            'CREATE POLICY lcm_tenant_isolation ON public.%I
                 USING (tenant_id::text = current_setting(''app.tenant_id'', true))
                 WITH CHECK (tenant_id::text = current_setting(''app.tenant_id'', true))',
            t.table_name
        );
    END LOOP;
END $$;
