-- Revert to the pre-ADR-0002 permissive policies (empty GUC = all rows) and owner-rights views.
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
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS lcm_tenant_isolation ON public.%I', t.table_name);
        EXECUTE format(
            'CREATE POLICY %I ON public.%I USING (
                 current_setting(''app.tenant_id'', true) IS NULL
                 OR current_setting(''app.tenant_id'', true) = ''''
                 OR tenant_id::text = current_setting(''app.tenant_id'', true))',
            t.table_name || '_tenant_isolation', t.table_name
        );
    END LOOP;
END $$;

DO $$
DECLARE
    v record;
BEGIN
    FOR v IN SELECT table_name FROM information_schema.views WHERE table_schema = 'public'
    LOOP
        EXECUTE format('ALTER VIEW public.%I RESET (security_invoker)', v.table_name);
    END LOOP;
END $$;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM lcm_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE USAGE, SELECT, UPDATE ON SEQUENCES FROM lcm_app;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM lcm_app;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM lcm_app;
REVOKE USAGE ON SCHEMA public FROM lcm_app;
