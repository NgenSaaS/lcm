-- TallyPrime Windows agent (paid add-on module `tally_agent`).
-- A tenant pairs a Windows PC that runs TallyPrime; the agent collects invoice jobs from the
-- accounting outbox and posts them to Tally on that PC. Everything here is tenant-scoped under RLS.

-- One row per paired PC. Only a SHA-256 of the device secret is stored.
CREATE TABLE IF NOT EXISTS accounting_agents (
    id              VARCHAR(64) PRIMARY KEY,
    tenant_id       VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name            VARCHAR(120) NOT NULL DEFAULT '',
    machine_name    VARCHAR(120) NOT NULL DEFAULT '',
    agent_version   VARCHAR(32) NOT NULL DEFAULT '',
    secret_sha256   CHAR(64) NOT NULL,
    created_by      VARCHAR(64),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at    TIMESTAMPTZ,
    tally_reachable BOOLEAN,
    tally_companies JSONB NOT NULL DEFAULT '[]'::jsonb,
    last_error      TEXT,
    paused          BOOLEAN NOT NULL DEFAULT FALSE,
    revoked_at      TIMESTAMPTZ,
    revoked_reason  VARCHAR(32)
);
CREATE INDEX IF NOT EXISTS accounting_agents_tenant_idx ON accounting_agents (tenant_id);

-- One-time pairing codes, made by a signed-in admin or boss. Only a SHA-256 is stored.
CREATE TABLE IF NOT EXISTS accounting_agent_pairing_codes (
    code_sha256  CHAR(64) PRIMARY KEY,
    tenant_id    VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    created_by   VARCHAR(64),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at   TIMESTAMPTZ NOT NULL,
    used_at      TIMESTAMPTZ,
    used_by_agent VARCHAR(64),
    failed_tries SMALLINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS accounting_agent_pairing_codes_tenant_idx
    ON accounting_agent_pairing_codes (tenant_id);

-- Tally companies a tenant posts to, with the ledger mapping for each. One is the default.
-- `ledgers` holds the ledger list the agent read from Tally (for the mapping drop-downs).
CREATE TABLE IF NOT EXISTS accounting_tally_companies (
    id              VARCHAR(64) PRIMARY KEY,
    tenant_id       VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    company_name    VARCHAR(200) NOT NULL,
    is_default      BOOLEAN NOT NULL DEFAULT FALSE,
    mapping         JSONB NOT NULL DEFAULT '{}'::jsonb,
    ledgers         JSONB NOT NULL DEFAULT '[]'::jsonb,
    sender_agent_id VARCHAR(64),
    updated_by      VARCHAR(64),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, company_name)
);

-- Lease columns: a job handed to an agent returns to the queue if no result arrives in time.
ALTER TABLE accounting_sync_outbox ADD COLUMN IF NOT EXISTS leased_until TIMESTAMPTZ;
ALTER TABLE accounting_sync_outbox ADD COLUMN IF NOT EXISTS leased_by VARCHAR(64);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['accounting_agents', 'accounting_agent_pairing_codes', 'accounting_tally_companies'] LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO lcm_app', t);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS lcm_tenant_isolation ON %I', t);
    EXECUTE format($p$CREATE POLICY lcm_tenant_isolation ON %I
        USING (tenant_id::text = current_setting('app.tenant_id', true))
        WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true))$p$, t);
  END LOOP;
END $$;
