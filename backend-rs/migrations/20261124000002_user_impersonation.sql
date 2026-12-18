-- Super-admin impersonation of a user in the same workspace (support and debugging).
-- One row per impersonation. The browser receives a one-time hand-off code (only a SHA-256 is
-- stored), exchanges it for a short-lived access token bound to this row, and every request with
-- that token is checked against the row: ending it (or starting another) cuts the token off.
CREATE TABLE IF NOT EXISTS user_impersonations (
    id                VARCHAR(64) PRIMARY KEY,
    tenant_id         VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    actor_user_id     VARCHAR(64) NOT NULL,
    target_user_id    VARCHAR(64) NOT NULL,
    handoff_sha256    CHAR(64) NOT NULL,
    handoff_expires_at TIMESTAMPTZ NOT NULL,
    handoff_used_at   TIMESTAMPTZ,
    started_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at        TIMESTAMPTZ NOT NULL,
    ended_at          TIMESTAMPTZ,
    ended_reason      VARCHAR(32),
    ip                VARCHAR(64),
    user_agent        VARCHAR(400)
);
CREATE INDEX IF NOT EXISTS user_impersonations_tenant_idx ON user_impersonations (tenant_id);
-- At most one open impersonation per super admin.
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_impersonations_one_open
    ON user_impersonations (actor_user_id) WHERE ended_at IS NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON user_impersonations TO lcm_app;
ALTER TABLE user_impersonations ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_impersonations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lcm_tenant_isolation ON user_impersonations;
CREATE POLICY lcm_tenant_isolation ON user_impersonations
    USING (tenant_id::text = current_setting('app.tenant_id', true))
    WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
