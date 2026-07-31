# Logistics CRM

Cloud **freight sales CRM** for small and regional freight forwarders: clients → enquiries → pricing → quotations → invoices → shipments, plus a branded **client portal**, email (Brevo), bulk import, and management reports.

Multi-tenant SaaS: each workspace is `{slug}.{ROOT_DOMAIN}` with Postgres row-level isolation. See [docs/multitenancy.md](docs/multitenancy.md) and [docs/market-readiness-report.md](docs/market-readiness-report.md).

## Stack

| Layer | Technology |
|-------|------------|
| Frontend | React 19, Vite 8, Tailwind 4, TanStack Query/Table, Zustand, React Router |
| API | Rust (Axum + sqlx), OpenAPI via utoipa; Alembic retained for base schema; `lcm-seed` for demo tenants |
| Data | PostgreSQL 16, Redis, PgBouncer (prod) |
| Auth | JWT in **httpOnly cookies** + CSRF double-submit (not localStorage) |
| Workers | Rust bulk-import / webhooks / accounting (Redis Streams; optional Kafka via Redpanda overlay) |
| Deploy | Docker Compose, nginx, GitHub Actions → Docker Hub → VPS |

## Prerequisites

- Node.js 18+
- Rust 1.84+ (local API) or Docker
- Python 3.12+ (optional: Alembic / legacy seed scripts only)
- Docker (recommended for full stack)
- PostgreSQL + Redis (or use Compose)

## Quick start (Docker)

```bash
docker compose up --build
```

- **App (Vite):** http://localhost:5173 — proxies `/api` → crm-api `:8080`, `/api/portal` → portal-api `:8081`
- **API docs:** http://localhost:8080/docs (disabled when `ENVIRONMENT=production`)
- Demo staff (dev only): master platform admin `reachpraburaj@gmail.com` (password set in seed); other demo users `*@demo.com` / `demo` when `AUTH_ALLOW_EMAIL_ONLY=false`

Dev tenant header: `X-Tenant-Slug: default` (sent automatically by the SPA in development).

## Local API (without Docker)

```bash
cd backend-rs
# set DATABASE_URL (postgres://), REDIS_URL, JWT_SECRET (≥32 chars)
cargo run -p crm-api
# optional: cargo run -p portal-api
```

Base schema (first time): run Alembic from `backend/` once, then sqlx migrations via `RUN_MIGRATIONS=true` or `cargo run -p lcm-migrate`.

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

Examples: [`backend/.env.example`](backend/.env.example), [`.env.deploy.example`](.env.deploy.example).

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
| `cd backend && pytest` | API tests (needs Postgres) |
