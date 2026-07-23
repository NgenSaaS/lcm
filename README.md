# Logistics CRM

Freight forwarding CRM for small and mid-size forwarders (5â€“50 staff). Covers the full sales pipeline â€” **enquiry â†’ collaborative pricing â†’ quotation â†’ invoice â†’ shipment tracking** â€” with a **client portal**, management reports, PDF documents, and email integration.

Built for freight forwarders in **India and Southeast Asia**, deployable on your own VPS or on-prem server via Docker.

**Version 1.0**

## What's included

| Module | Description |
|--------|-------------|
| **Dashboard** | KPIs and charts for sales pipeline health |
| **Clients** | CRM client records with auto-provisioned portal logins |
| **Enquiries** | Sea/air import/export with cargo lines, pricing assignments, HS codes |
| **Quotations** | Linked to enquiries; public accept/reject links for clients |
| **Invoices** | Line items, payment status, PDF invoice & bill of lading |
| **Shipments** | Status tracking with map view (admin + portal) |
| **Reports** | Management analytics with export and email |
| **Client portal** | Read-only self-service for enquiries, quotes, invoices, shipments |
| **Bulk import** | Excel templates with async worker (super-admin) |
| **Email** | Brevo integration for transactional email and invoice sharing |

## Tech stack

| Layer | Technology |
|-------|------------|
| Frontend | React 19, Vite, Tailwind CSS, TanStack Table/Query |
| Backend | FastAPI, SQLAlchemy 2, Alembic, PostgreSQL 16, Redis 7 |
| Auth | JWT + bcrypt, 5-role RBAC |
| Documents | WeasyPrint (invoice/BL PDF + DOCX) |
| Deploy | Docker Compose, Nginx, GitHub Actions CI/CD |

## Quick start (production)

### Prerequisites

- Docker and Docker Compose
- A VPS or server (2 vCPU, 4 GB RAM minimum recommended)
- Domain name with TLS (Let's Encrypt)

### 1. Clone and configure

```bash
git clone <your-repo-url> logistics-crm
cd logistics-crm
cp .env.deploy.example .env
```

Edit `.env` â€” **required for production:**

```bash
POSTGRES_PASSWORD=<strong-password>
JWT_SECRET=$(openssl rand -hex 32)
CORS_ORIGINS=https://crm.yourdomain.com
AUTH_ALLOW_EMAIL_ONLY=false
SEED_DEMO_STAFF_USERS=false
OPENAPI_DOCS_ENABLED=false
BREVO_API_KEY=<your-brevo-key>   # optional; can also set in Settings UI
```

### 2. Run production stack

```bash
docker compose -f docker-compose.prod.yml up --build -d
```

Open **http://localhost** (or your domain via reverse proxy). Nginx serves the React build and proxies `/api/` to the API.

### 3. First admin login

Production does **not** create demo staff users by default. After the stack is up, create the first admin inside the API container:

```bash
docker compose -f docker-compose.prod.yml exec api \
  env BOOTSTRAP_ADMIN_PASSWORD='replace-with-a-strong-password' \
  python scripts/bootstrap_admin.py --email admin@yourdomain.com --name "Admin User"
```

For VPS/pre-built image deployments, use the same command with `docker-compose.deploy.yml` from the deploy directory.

Development/demo environments may opt in to seeded `@demo.com` users with `SEED_DEMO_STAFF_USERS=true`. Never enable demo seeding or passwordless login in production.

**Client portal users** receive a random 16-character password when a client is created - shown once in the create-client confirmation. They must change it on first login.
## Development

### Dev stack (hot reload)

```bash
docker compose up --build
```

- **Frontend:** http://localhost:5173 (Vite proxies `/api` â†’ API)
- **API docs:** http://localhost:8000/docs
- **Demo login:** dev compose sets `SEED_DEMO_STAFF_USERS=true` and `AUTH_ALLOW_EMAIL_ONLY=true`; login with `{ "email": "admin@demo.com" }` only (no password)

Dev compose intentionally enables seeded demo users and passwordless demo login. **Never use these settings in production.**

### Local without Docker

```bash
# Backend
cd backend
pip install -r requirements.txt
cp .env.example .env
alembic upgrade head
uvicorn app.main:app --reload

# Frontend (separate terminal)
npm install
npm run dev
```

Set `VITE_API_BASE_URL=http://localhost:8000` in root `.env` if not using the Vite proxy.

## VPS deployment (CI/CD)

Images are built and pushed to Docker Hub on push to `main` / `develop`. See:

- [`.github/DEPLOY.md`](.github/DEPLOY.md) â€” GitHub Actions setup
- [`docs/deployment-docker-hub-vps.md`](docs/deployment-docker-hub-vps.md) â€” VPS steps
- [`docker-compose.deploy.yml`](docker-compose.deploy.yml) â€” pull pre-built images

## Security (production checklist)

| Item | Production setting |
|------|-------------------|
| `AUTH_ALLOW_EMAIL_ONLY` | **`false`** |
| `SEED_DEMO_STAFF_USERS` | **`false`** in production; use bootstrap admin instead |
| `JWT_SECRET` | Strong random value (`openssl rand -hex 32`) |
| `OPENAPI_DOCS_ENABLED` | **`false`** (disables `/docs`) |
| `POSTGRES_PASSWORD` | Strong, unique |
| Portal passwords | Random on create; user must change on first login |
| Brevo API key | Stored server-side; masked in Settings API responses |
| Rate limiting | Login: 10/min per email; Brevo send: 30/min per user |
| JWT sessions | Access 30 min + refresh 7 days; logout revokes tokens |
| OAuth SSO | Google Workspace + Azure AD (staff, env-gated) |
| Audit trail | Append-only `audit_logs`; query at `/api/audit-logs` (admin/boss) |
| Security headers | API middleware + nginx (X-Frame-Options, CSP, HSTS at edge) |

SOC 2 Type II readiness program: [`docs/soc2-readiness/README.md`](docs/soc2-readiness/README.md)

Full market readiness analysis: [`docs/market-readiness-report.html`](docs/market-readiness-report.html)

Market-ready implementation path: [`docs/market-ready-implementation-path.html`](docs/market-ready-implementation-path.html)

## API overview

Base path: `/api` (staff, JWT) and `/api/public` (unauthenticated)

| Endpoint | Description |
|----------|-------------|
| `POST /api/auth/login` | JWT login `{ email, password }` |
| `GET /api/auth/me` | Current user |
| `POST /api/auth/change-password` | Portal users only |
| `GET/POST /api/clients` | Client CRUD |
| `GET/POST /api/enquiries` | Enquiry CRUD |
| `GET/POST /api/quotations` | Quotation CRUD |
| `GET/POST /api/invoices` | Invoice CRUD + PDF/BL documents |
| `GET/PATCH /api/shipments` | Shipment tracking (admin/boss) |
| `GET /api/portal/*` | Client portal (scoped by client) |
| `GET /api/analytics/dashboard` | Dashboard KPIs |
| `GET /api/analytics/reports` | Management reports |
| `POST /api/brevo/send` | Brevo email proxy |
| `GET/POST /api/public/quotations/{id}/respond` | Public quote accept/reject |

OpenAPI: `/docs` when `OPENAPI_DOCS_ENABLED=true` (dev only).

## User roles

| Role | Access |
|------|--------|
| **Admin** | Full CRM; Settings edit + bulk import (super-user only) |
| **Boss** | Reports, shipments, users; read-only Settings |
| **Sales** | Clients, enquiries, quotations, invoices |
| **Pricing** | Assigned enquiry pricing only |
| **Client portal** | Read-only portal for own client data |

User manual: [`docs/user-manual/README.md`](docs/user-manual/README.md) (also in-app under **Help**).

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Vite dev server |
| `npm run build` | Production frontend build |
| `npm run test` | Frontend unit tests (Vitest) |
| `npm run test:e2e` | End-to-end tests (Playwright) |
| `cd backend && pytest` | Backend tests |
| `cd backend && python scripts/bootstrap_admin.py --email admin@example.com --name "Admin User"` | Create or rotate the first production admin |

## CI/CD

On every PR and push to `main` / `develop`: backend pytest, frontend Vitest, ESLint, Playwright e2e.

After successful tests on push: Docker images â†’ Docker Hub â†’ VPS deploy (`develop` â†’ staging, `main` â†’ production).

## License

Proprietary â€” all rights reserved.


