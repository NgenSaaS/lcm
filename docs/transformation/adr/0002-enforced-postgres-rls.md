# ADR-0002: Enforced Postgres row-level security as the second isolation layer

- Status: Accepted (2026-11-16)
- Context: RLS existed but did nothing. The app connected as the `logistics` superuser (superusers
  bypass RLS even with `FORCE`), every policy allowed all rows when `app.tenant_id` was `''` (the
  value a pooled connection reverts to), two migrations used a different GUC
  (`app.current_tenant_id`), seven tenant tables had no RLS, and the `v_*` views ran with their
  owner's rights.
- Decision:
  1. Migration `20261116000001_rls_enforce` creates `lcm_app` (NOLOGIN, no superuser, no
     BYPASSRLS), grants it DML, and gives the connecting role membership.
  2. Every `public` table with a `tenant_id` column (54 today, future ones via the same loop when the
     migration pattern is reused) gets RLS enabled + forced and one fail-closed policy
     `lcm_tenant_isolation`: `tenant_id::text = current_setting('app.tenant_id', true)` for both
     `USING` and `WITH CHECK`. Unset/empty GUC ⇒ no rows.
  3. All `public` views become `security_invoker = true`.
  4. `lcm_db::apply_rls_session` / `begin_tenant_tx` run `SET LOCAL ROLE lcm_app` and
     `set_config('app.tenant_id', $1, true)` (parameterised — no string-built SQL). Both are
     transaction-scoped, so PgBouncer transaction pooling cannot leak them.
  5. crm-api handlers use `staff::tenant_tx` for tenant data. Migrated so far: clients (list, get,
     delete), enquiries/quotations/invoices (list, get, create, update, delete), shipments (list, get,
     create, update). Remaining modules keep app-level `WHERE tenant_id` scoping on the superuser
     connection and are migrated module by module.
  6. Cross-tenant work (platform admin, workers, webhook routing, auth lookups) deliberately stays on
     the connection role outside tenant transactions.
- Consequences:
  - A forgotten `WHERE tenant_id` in a migrated handler can no longer leak data
    (`lcm-db/tests/rls_enforced.rs` proves this with deliberately unfiltered SQL, and fails against
    the old policies).
  - Each migrated request runs in a transaction (`BEGIN` + 2 `SET`s + `COMMIT`) — a few hundred
    microseconds on a local DB.
  - Rollback: `DB_RLS_ROLE=` (empty) makes the app skip `SET ROLE` without a deploy of new code; the
    `.down.sql` restores the old permissive policies.
  - Follow-up (done 2026-11-17): `lcm_db::provision_app_login` creates the non-superuser login
    `lcm_api` from `DB_APP_PASSWORD` during the migration step (the password never sits in a
    migration file). It keeps BYPASSRLS so platform/worker paths outside tenant transactions still
    work; inside them `SET LOCAL ROLE lcm_app` applies the policies. It cannot run DDL,
    `COPY ... PROGRAM`, `ALTER SYSTEM` or create roles. Owner/superuser stays on
    `DATABASE_DIRECT_URL` for migrations only.
