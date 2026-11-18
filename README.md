# Logistics CRM

Cloud **freight sales CRM** for small and regional freight forwarders: clients → enquiries → pricing → quotations → invoices → shipments, plus a branded **client portal**, email (Brevo), bulk import, and management reports.

Multi-tenant SaaS: each workspace is `{slug}.{ROOT_DOMAIN}` with Postgres row-level isolation. See [docs/multitenancy.md](docs/multitenancy.md) and [docs/market-readiness-report.md](docs/market-readiness-report.md).

## Stack

| Layer | Technology |
|-------|------------|
| Frontend | React 19, Vite 8, Tailwind 4, TanStack Query/Table, Zustand, React Router |
| API | Rust (Axum + sqlx), OpenAPI via utoipa; `lcm-migrate` baseline + sqlx; `lcm-seed` for demo tenants |
| Data | PostgreSQL 16, Redis, PgBouncer (prod) |
| Auth | JWT in **httpOnly cookies** + CSRF double-submit (not localStorage) |
| Workers | Rust bulk-import / webhooks / accounting (Redis Streams; optional Kafka via Redpanda overlay) |
| Deploy | Docker Compose, nginx, GitHub Actions → Docker Hub → VPS |

## Prerequisites

- Node.js 18+
- Rust 1.84+ (local API) or Docker
- Docker (recommended for full stack)
- PostgreSQL + Redis (or use Compose)

## Quick start (Docker)

Windows (Docker Desktop running):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\local-up.ps1
```

macOS / Linux:

```bash
docker compose up -d --build && docker compose --profile seed run --rm demo-seed
```

- **App (Vite):** http://localhost:5173 — proxies `/api` → crm-api `:8080`, `/api/portal` → portal-api `:8081`; on localhost the app uses the `alpha` demo workspace (`VITE_DEV_TENANT_SLUG`)
- **API docs:** http://localhost:8080/docs (disabled when `ENVIRONMENT=production`)
- **Lead ingest:** http://localhost:8090 — webhooks `/v1/webhooks/{email,whatsapp,sms}`; uses a built-in fake model unless `LLM_PROVIDER` and an API key are set
- **Demo logins (local only):** `admin@alpha.demo` / `Demo#Verify2026!`, `sales@alpha.demo` / `demo` (also `bravo`, `charlie`)
- Stop: `docker compose down` (keeps data) · reset everything: `docker compose down -v`

## Production mode on your machine

Runs the production stack locally (`ENVIRONMENT=production`, release images, nginx + TLS, PgBouncer, all workers) — use it to check behaviour before a deploy. Double-click `scripts\local-up-prod.cmd` (Docker Desktop running). On first run it creates `.env.prod.local`, generates local secrets and strong demo passwords, copies the mkcert certificate into `docker/certs/local/`, and lists any hosts-file lines you still need.

| Compose file | Purpose |
| --- | --- |
| `docker-compose.yml` | Development: Vite hot reload, debug builds, published DB/Redis ports, fake AI model |
| `docker-compose.prod.yml` | Production stack built from source (base for the local production mode) |
| `docker-compose.prod.local.yml` | Overlay on `prod.yml`: TLS on `:8443`, mkcert certificate, no HSTS, sign-up off without Brevo, lead-ingest only when an AI key is set |
| `docker-compose.deploy.yml` | VPS: same services as `prod.yml` but pulls CI-built images from Docker Hub |
| `docker-compose.rust.yml` | Optional Redpanda (Kafka) experiments with the dev stack |
| `docker-compose.security.yml` | OWASP ZAP and k6 against the running `lcm-prod` stack |

- **App:** https://alpha.exphosted.com:8443 (also `bravo`, `charlie`); platform console https://exphosted.com:8443
- **Logins:** `admin@alpha.demo`, `sales@alpha.demo`, `portal@alpha.demo` and the platform admin; passwords are in `.env.prod.local`, and the script prints them at the end
- **Hosts file:** `127.0.0.1 exphosted.com alpha.exphosted.com bravo.exphosted.com charlie.exphosted.com platform.exphosted.com`
- **AI lead parsing:** add `ANTHROPIC_API_KEY` and/or `OPENAI_API_KEY` to `.env.prod.local` and re-run
- Stop: `scripts\local-up-prod.cmd -Down` (keeps data). API docs are off in production mode.

## Local API (without Docker)

```bash
cd backend-rs
# set DATABASE_URL (postgres://), REDIS_URL, JWT_SECRET (≥32 chars)
cargo run -p crm-api
# optional: cargo run -p portal-api
```

Base schema (first time): `cargo run -p lcm-migrate -- upgrade` (or `RUN_MIGRATIONS=true` on crm-api).

```bash
npm install
npm run dev
```

## Environment

| Variable | Purpose |
|----------|---------|
| `JWT_SECRET` | Access/refresh signing (≥32 chars; required strong in production) |
| `DATABASE_URL` | Postgres (`postgres://` for Rust; `postgresql+psycopg://` for seed scripts) |
| `REDIS_URL` | Cache, rate limits, JWT denylist, import queue |
| `CORS_ORIGINS` | Explicit allowlist (required in production) |
| `ROOT_DOMAIN` | Apex for `{slug}.{ROOT_DOMAIN}` tenants |
| `DEFAULT_TENANT_SLUG` | Fallback workspace (usually `default`) |
| `AUTH_ALLOW_EMAIL_ONLY` | **Dev only** — must be `false` in production |
| `BREVO_API_KEY` / per-tenant Brevo settings | Transactional email |
| `SETTINGS_ENCRYPTION_KEY` | Optional Fernet key for secrets at rest |
| `SENTRY_DSN` | Optional error monitoring |
| `STRIPE_*` | Billing (commercial SaaS MVP) |
| `VITE_API_BASE_URL` | Empty for same-origin `/api`; set if API is on another origin |
| `VITE_DEV_TENANT_SLUG` | Dev tenant slug (default `default`) |
| `VITE_APP_VERSION` / `GIT_SHA` | Build metadata for support |

Examples: [`vps/.env.saas.example`](vps/.env.saas.example), [`.env.deploy.example`](.env.deploy.example).

## Features

- **Staff roles:** admin, sales, pricing, boss — role-gated routes and APIs
- **Client portal:** view-only CRM + shipments; forced password change
- **Quotations:** email + public accept/reject links (`/api/public/...`)
- **Documents:** invoice / BL PDF generation
- **Bulk Excel import** with async worker and rejection workbook
- **Settings:** branding, Brevo, UI, email templates (per tenant)
- **Platform operators:** `/platform` + `/api/platform/tenants` (provision/suspend)

## Auth model

- Login issues **httpOnly** access + refresh cookies and a readable CSRF cookie
- SPA sends cookies (`withCredentials`) and `X-CSRF-Token` on mutating requests
- JWT claims include `tenant_id` / `tenant_slug`; host/header tenant must match
- Logout denylists JTIs in Redis

## Production

```bash
docker compose -f docker-compose.prod.yml up --build
# or deploy stack:
# docker-compose.deploy.yml + .env from .env.deploy.example
```

CI/CD: [`.github/DEPLOY.md`](.github/DEPLOY.md). Cutover: [docs/multitenancy.md](docs/multitenancy.md). Backups: [docs/backup-restore.md](docs/backup-restore.md).

## Documentation

| Doc | Description |
|-----|-------------|
| [User manual](docs/user-manual/README.md) | Role guides (also in-app Help) |
| [Multitenancy](docs/multitenancy.md) | Subdomain tenancy cutover |
| [Security overview](docs/security-overview.md) | Engineering controls (not a certification) |
| [SOC 2 Type I prep](docs/soc2/README.md) | Deal-gated policies + control matrix (not attested) |
| [Market readiness](docs/market-readiness-report.md) | Competitive / gap analysis |
| [Implementation roadmap](docs/implementation-roadmap.md) | P0–P4 build checklist |
| [Pilot checklist](docs/pilot-provisioning-checklist.md) | Design-partner onboarding |
| [Demo verification tenants](docs/demo-verification-tenants.md) | Seeded alpha/bravo/charlie isolation checks |
| [Production posture](docs/pilot-production-checklist.md) | Prod/staging deploy gates (post-68) |
| [Security FAQ](docs/security-faq.md) | Trust Center draft for diligence |
| [Load & pen RoE](docs/security-roe-load-pen.md) | Rules of engagement for k6 + pen |
| [Load testing (k6)](loadtest/README.md) | Smoke/average/peak/soak scenarios |
| [Pen test tracker](docs/security-pentest.md) | OWASP prep + findings log |
| [Pen engagement package](docs/security-pen-engagement-package.md) | Vendor handoff + SLA |
| [Go / no-go](docs/load-pen-go-no-go.md) | Load + pen release gate |
| [Support](docs/support-severity.md) | Severity and escalation |

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Vite dev server |
| `npm run build` | Production SPA build |
| `npm run test` | Vitest |
| `npm run test:e2e` | Playwright local CRM suite |
| `npm run test:e2e:smoke` | Playwright @smoke only |
| `npm run test:e2e:api` | Playwright against Vite + FastAPI (`@api`) |
| `npm run test:e2e:staging` | Playwright against `E2E_BASE_URL` |
| `npm run test:e2e:ui` | Playwright UI mode |
| `cd backend-rs && cargo test --workspace --lib --bins` | Rust unit tests |
| `cargo run -p lcm-migrate -- upgrade` | Baseline + sqlx migrate |
