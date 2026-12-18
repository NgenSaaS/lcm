# Multi-tenancy cutover runbook

Short guide for enabling SaaS tenant isolation (`{slug}.{ROOT_DOMAIN}`) on an existing single-tenant LCM deployment.

## What changes

- Every CRM row gains a `tenant_id`. Existing data is assigned to the **default** tenant (`id=t_default`, slug=`DEFAULT_TENANT_SLUG`, usually `default`).
- Login is scoped by `(tenant_id, email)` — the same email can exist in different workspaces.
- Host header drives tenant resolution (`acme.crm.example.com` → slug `acme`). Apex / `www` falls back to the default tenant.
- Platform operators (`is_platform_admin`, `tenant_id IS NULL`) manage tenants via `/api/platform/*` from `admin.` / `platform.` hosts (or any `/api/platform` path).

## Preflight

1. Take a DB backup.
2. Set deploy env (see `.env.deploy.example`):
   - `ROOT_DOMAIN` — apex without scheme (e.g. `crm.example.com`)
   - `DEFAULT_TENANT_SLUG=default`
   - Optional `SETTINGS_ENCRYPTION_KEY` (Fernet) if you will encrypt per-tenant Brevo keys
3. DNS: create `*.{ROOT_DOMAIN}` (and apex) A/AAAA (or CNAME) pointing at the VPS.
4. TLS: issue a wildcard cert for `*.{ROOT_DOMAIN}` (or use a reverse proxy that terminates wildcard TLS).
5. Nginx: keep forwarding `Host` to the API (`proxy_set_header Host $host;` — already in `docker/nginx-web.conf`). Optionally set `server_name crm.example.com *.crm.example.com;`.

## Cutover steps

1. **Deploy** the build that includes migration `018_multitenancy` and the TenantMiddleware.
2. **Migrate**:

   ```bash
   alembic upgrade head
   ```

   Migration 018 creates `tenants`, backfills `tenant_id`, converts settings PKs to `tenant_id`, and enables Postgres RLS.
3. **Restart** API workers so lifespan runs `ensure_default_tenant` before seeding.
4. **Smoke**:
   - Apex / default slug: login as existing admin → `/api/auth/me` returns `tenantId` / `tenantSlug`.
   - Create a second tenant via platform API (or SQL), log in with the same email under each slug — each sees only its own clients.
5. **CORS**: either list every tenant origin in `CORS_ORIGINS`, or rely on the built-in `allow_origin_regex` for `https://*.{ROOT_DOMAIN}` (HTTP allowed only when `ENVIRONMENT=development`).

## Local development

- No subdomain: the frontend sends `X-Tenant-Slug` (from `VITE_DEV_TENANT_SLUG` or `localStorage.lcm_dev_tenant_slug`, default `default`).
- Backend accepts that header only when `ENVIRONMENT` is `development` / `test` (or `TESTING=true`).
- To rehearse **Host-based** tenancy like staging (HTTPS on `:8443` with your mkcert wildcard; Apache :443 untouched), see [demo-verification-tenants.md — Local prod-posture (Windows)](demo-verification-tenants.md#local-prod-posture-windows).

## Platform operators

Create a platform admin (SQL example):

```sql
INSERT INTO users (id, tenant_id, email, name, role, is_platform_admin, hashed_password)
VALUES (
  'u_platform',
  NULL,
  'ops@example.com',
  'Platform Ops',
  'admin',
  TRUE,
  '<bcrypt hash>'
);
```

Then call `POST /api/auth/login` against a platform host (`Host: platform.{ROOT_DOMAIN}`) and use `/api/platform/tenants` to provision / suspend / add admins. The SPA exposes a minimal list at `/platform` when `user.isPlatformAdmin` is true.

## Rollback

- App rollback alone is unsafe once clients write `tenant_id`-scoped rows.
- Prefer restore from the pre-migration backup, or `alembic downgrade 017_bulk_import_worker` only on a disposable environment (downgrade drops `tenant_id` columns).

## Verification checklist

- [ ] Migration 018 applied; `tenants` has `t_default`
- [ ] Existing users have `tenant_id = t_default`
- [ ] Cross-tenant IDOR returns 404 for `/api/clients/{id}` and `/api/quotations/{id}`
- [ ] Suspended tenant returns 403 for any CRM request
- [ ] JWT issued on tenant A rejected on tenant B (`Token tenant mismatch`)
- [ ] Unknown subdomain → public branding 404 → SPA `/workspace-not-found`
