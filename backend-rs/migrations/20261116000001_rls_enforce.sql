-- ADR-0002 / security finding C1: make Postgres row-level security an effective second layer.
--
-- Before: every policy allowed all rows when app.tenant_id was '' (the value a pooled
-- connection reverts to after any SET LOCAL), two migrations used a different GUC name
-- (app.current_tenant_id), several tenant tables had no RLS at all, and the app connected as
-- a superuser (which bypasses RLS even with FORCE). Views ran with their owner's rights.
--
-- After:
--   * NOLOGIN role lcm_app (no superuser, no BYPASSRLS). Tenant transactions do
--     `SET LOCAL ROLE lcm_app` + `set_config('app.tenant_id', <id>, true)` (lcm_db::apply_rls_session).
--   * Every public table with a tenant_id column has RLS enabled + forced and exactly one
--     fail-closed policy: rows are visible/writable only when tenant_id = app.tenant_id.
--     An unset/empty GUC matches nothing.
--   * Views are security_invoker so RLS applies through them.
--   * Platform/worker code that legitimately spans tenants keeps running on the connection role
--     (outside a tenant transaction) — that path is unchanged by this migration.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lcm_app') THEN
        CREATE ROLE lcm_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
    END IF;
END $$;

GRANT USAGE ON SCHEMA public TO lcm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO lcm_app;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO lcm_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO lcm_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO lcm_app;

-- The connecting role must be a member to `SET ROLE lcm_app` (no-op for superusers, required on
-- managed Postgres such as RDS where the app user is not a superuser).
DO $$
BEGIN
    EXECUTE format('GRANT lcm_app TO %I', current_user);
END $$;

DO $$
DECLARE
    t   record;
    pol record;
BEGIN
    FOR t IN
        SELECT c.table_name
        FROM information_schema.columns c
        JOIN information_schema.tables tb
          ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name
        WHERE c.table_schema = 'public'
          AND c.column_name = 'tenant_id'
          AND tb.table_type = 'BASE TABLE'
    LOOP
        FOR pol IN
            SELECT policyname FROM pg_policies
            WHERE schemaname = 'public' AND tablename = t.table_name
        LOOP
            EXECUTE format('DROP POLICY %I ON public.%I', pol.policyname, t.table_name);
        END LOOP;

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

DO $$
DECLARE
    v record;
BEGIN
    FOR v IN SELECT table_name FROM information_schema.views WHERE table_schema = 'public'
    LOOP
        EXECUTE format('ALTER VIEW public.%I SET (security_invoker = true)', v.table_name);
    END LOOP;
END $$;
