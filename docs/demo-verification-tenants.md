# Demo verification tenants

Three workspaces for multi-tenant isolation checks, each with a full CRM demo seed (curated `sample_*` rows plus a modest bulk set).

## Provision + seed

### Thin smoke (Rust `lcm-seed`)

```bash
# Tenants + admin/staff + one sample CRM chain per slug
docker compose -f docker-compose.prod.yml -f docker-compose.prod.local.yml --env-file .env.prod.local -p lcm-prod --profile seed run --rm demo-seed
# Force password / module refresh:
docker compose -f docker-compose.prod.yml -f docker-compose.prod.local.yml --env-file .env.prod.local -p lcm-prod --profile seed run --rm \
  -e DEMO_SEED_FORCE=1 demo-seed

# Local without Docker
cd backend-rs && DATABASE_URL=postgres://... cargo run -p lcm-seed
```

### Full visualization / certification (Python `DEMO_BULK_COUNT`)

Curated `sample_*` plus bulk rows (default **75** per entity: clients, enquiries, quotations, invoices) plus shipments, staff extras, templates.

```bash
docker compose -f docker-compose.prod.yml -f docker-compose.prod.local.yml --env-file .env.prod.local -p lcm-prod \
  --profile seed run --rm demo-seed
```

| Env | Purpose | Default |
|-----|---------|---------|
| `DEMO_TENANT_ADMIN_PASSWORD` | Shared tenant admin password | `Demo#Verify2026!` |
| `DEMO_STAFF_PASSWORD` | Staff roles password (`lcm-seed`) | `demo` |
| `DEMO_SEED_FORCE` / `--force` | Refresh existing tenants | off |
| `DEMO_BULK_COUNT` | Bulk rows per entity (full seed) | `75` |

Use **`seed`** for cutover smoke **and** product visualization: Rust `lcm-seed` now upserts a 6-client freight pipeline (enquiries, quotes, invoices, shipments) per tenant. `DEMO_SEED_FORCE=1` wipes those catalog rows first.

## Product visualization checklist

After `seed-full` on alpha (same for bravo/charlie):

- [ ] Clients list shows curated + bulk rows (names/company non-empty)
- [ ] Enquiries / Quotations / Invoices lists populated with status/amounts
- [ ] Shipments admin list has tracking rows
- [ ] `/reports` KPIs non-zero (enquiries, billed, etc.)
- [ ] Settings → Demo data status shows Installed (`v11`)
- [ ] Sales/pricing/boss demo users can log in

## Credentials

| Slug | Name | Admin email | Password |
|------|------|-------------|----------|
| `alpha` | Alpha Freight Demo | `admin@alpha.demo` | `Demo#Verify2026!` |
| `bravo` | Bravo Logistics Demo | `admin@bravo.demo` | `Demo#Verify2026!` |
| `charlie` | Charlie Shipping Demo | `admin@charlie.demo` | `Demo#Verify2026!` |

- Plan: `growth`
- Per-tenant staff (password `demo` when email-only auth is off): `sales@{slug}.demo`, `pricing@{slug}.demo`, `boss@{slug}.demo`, plus regional extras (`sales.apac@{slug}.demo`, …)
- Login: Host `https://{slug}.{ROOT_DOMAIN}` (prod) or header `X-Tenant-Slug: {slug}` (dev only)

## Isolation smoke checklist

- [ ] `GET /api/platform/tenants` lists `alpha`, `bravo`, and `charlie` as active
- [ ] For each slug: login as admin → Clients and Enquiries are non-empty
- [ ] Token for `alpha` + `X-Tenant-Slug: bravo` (or bravo Host) does **not** return alpha’s clients
- [ ] `sales@alpha.demo` does not see bravo/charlie CRM rows

## Faster path (dev compose — header tenancy)

With [`docker-compose.yml`](../docker-compose.yml) (`ENVIRONMENT=development`), the SPA sends `X-Tenant-Slug`. After seeding:

```js
localStorage.setItem('lcm_dev_tenant_slug', 'alpha')  // or bravo / charlie / default
location.reload()
```

Open `http://localhost:5173`, log in with that tenant’s admin. This checks CRM isolation but **does not** validate Host-based tenancy used in staging/production.

## Local prod-posture (Windows)

Use [`docker-compose.prod.yml`](../docker-compose.prod.yml) + [`docker-compose.prod.local.yml`](../docker-compose.prod.local.yml) so tenant resolution matches staging (`Host: {slug}.{ROOT_DOMAIN}`) with **TLS on host port 8443**. System Apache on **:443 is left unchanged**.

### 1. Avoid clashing with the dev stack

- Leave Vite/dev on `:5173`; use Compose project `-p lcm-prod` so volumes stay on `pg_data_prod`.

### 2. TLS certificate (do not modify Apache)

Copy your mkcert wildcard into the repo (files are gitignored):

```powershell
mkdir docker\certs\local -Force
copy "C:\Bitnami\wampstack-8.1.11-0\apache2\conf\ssl0625\_wildcard.exphosted.com+1.pem" docker\certs\local\fullchain.pem
copy "C:\Bitnami\wampstack-8.1.11-0\apache2\conf\ssl0625\_wildcard.exphosted.com+1-key.pem" docker\certs\local\privkey.pem
```

Browser trust comes from the **mkcert CA already installed on this machine** (same cert Apache uses).

### 3. Env file

```powershell
copy .env.prod.local.example .env.prod.local
# Edit secrets: POSTGRES_PASSWORD, REDIS_PASSWORD, JWT_SECRET (≥32 chars, not a change-me* value)
```

Template sets `ROOT_DOMAIN=exphosted.com`, `AUTH_COOKIE_SECURE=true`, `ENABLE_HSTS=false` (so HSTS does not pin Hosts to Apache :443), `WEB_HTTPS_PORT=8443`, and HTTPS `CORS_ORIGINS` with `:8443`.

### 4. Windows hosts (admin)

```text
127.0.0.1 lcm.exphosted.com default.exphosted.com alpha.exphosted.com bravo.exphosted.com charlie.exphosted.com platform.exphosted.com
```

### 5. Bring up prod-style stack

Enable BuildKit so Rust services share one multi-bin compile + cargo cache mounts (`backend-rs/Dockerfile`):

```powershell
$env:DOCKER_BUILDKIT = "1"
$env:COMPOSE_DOCKER_CLI_BUILD = "1"
docker compose -f docker-compose.prod.yml -f docker-compose.prod.local.yml --env-file .env.prod.local -p lcm-prod up --build -d
# Open https://alpha.exphosted.com:8443  (not :443 — that remains Apache)
```

**Build tips:** cold `--build` should compile all Rust bins once (not per service). For API/UI iteration only:

```powershell
docker compose -f docker-compose.prod.yml -f docker-compose.prod.local.yml --env-file .env.prod.local -p lcm-prod up --build -d api portal-api web
```

Day-to-day Rust work: prefer host `cargo run -p crm-api` over Compose rebuilds. See [`performance-build.md`](performance-build.md).

### 6. Seed demo tenants

```powershell
# Thin smoke:
docker compose -f docker-compose.prod.yml -f docker-compose.prod.local.yml --env-file .env.prod.local -p lcm-prod --profile seed run --rm -e DEMO_SEED_FORCE=1 demo-seed
# Full visualization (75 bulk rows/entity):
docker compose -f docker-compose.prod.yml -f docker-compose.prod.local.yml --env-file .env.prod.local -p lcm-prod --profile seed run --rm demo-seed
```

### 7. Browser smoke matrix

| URL | Login | Expect |
|-----|--------|--------|
| `https://lcm.exphosted.com:8443` or `https://default.exphosted.com:8443` | default demo (`*@demo.com` / `demo`) | Default CRM demo |
| `https://alpha.exphosted.com:8443` | `admin@alpha.demo` / `Demo#Verify2026!` | Alpha-only clients |
| `https://bravo.exphosted.com:8443` | `admin@bravo.demo` / same | Bravo-only |
| `https://charlie.exphosted.com:8443` | `admin@charlie.demo` / same | Charlie-only |
| `https://platform.exphosted.com:8443/platform` | platform admin | Tenant list includes all three |

Use a **separate browser profile** (or clear site data) when switching Hosts — cookies are host-scoped. Prefer **HTTPS :8443** so Secure auth cookies are accepted.

Isolation: JWT from alpha against `Host: bravo.exphosted.com` must not return alpha’s clients.

## Stakeholder Playwright demo video seed checklist

Before `npm run test:e2e:demo` (see [e2e/README.md](../e2e/README.md)):

- [ ] Default (or `E2E_TENANT_SLUG`) tenant has clients, enquiries, quotations, invoices (run `seed_sample_data.py` if empty)
- [ ] Pricing user can open at least one enquiry (assigned / visible)
- [ ] Boss can open Reports, Settings, Audit logs
- [ ] Platform admin can open `/platform` and edit a tenant’s module checklist
- [ ] Optional portal chapter: create a `client_portal` user and set `E2E_PORTAL_EMAIL` / `E2E_PORTAL_PASSWORD`
- [ ] Vite proxies to the API (`VITE_PROXY_API` if not `127.0.0.1:8000`)

See also [pilot-provisioning-checklist.md](pilot-provisioning-checklist.md) and [pilot-production-checklist.md](pilot-production-checklist.md).
