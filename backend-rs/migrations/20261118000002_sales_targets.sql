-- Monthly targets (UI/UX review UX-14). Managers set a target per month for the whole team
-- (user_id NULL) or for one salesperson. Metrics match the dashboard tiles.
CREATE TABLE IF NOT EXISTS sales_targets (
    id          VARCHAR(64) PRIMARY KEY,
    tenant_id   VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    month       DATE NOT NULL CHECK (month = date_trunc('month', month)::date),
    user_id     VARCHAR(64) REFERENCES users(id) ON DELETE CASCADE,
    metric      VARCHAR(32) NOT NULL CHECK (metric IN ('enquiries', 'quotations', 'revenue_paid')),
    target      NUMERIC(14, 2) NOT NULL CHECK (target >= 0),
    updated_by  VARCHAR(64),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sales_targets
    ON sales_targets (tenant_id, month, COALESCE(user_id, ''), metric);

GRANT SELECT, INSERT, UPDATE, DELETE ON sales_targets TO lcm_app;
ALTER TABLE sales_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_targets FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lcm_tenant_isolation ON sales_targets;
CREATE POLICY lcm_tenant_isolation ON sales_targets
    USING (tenant_id::text = current_setting('app.tenant_id', true))
    WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
