# Playwright E2E

Industry-style frontend suite with Page Objects, role credentials, and four targets.

## Quick start (local JSON CRM — no backend)

```bash
npx playwright install chromium
npm run test:e2e
npm run test:e2e:smoke
npm run test:e2e:ui
```

Default mode (`E2E_MODE=local`) starts Vite with `VITE_LOCAL_CRM_ONLY=true` and runs all specs **except** those tagged `@api` / `@staging` / `@demo`.

Demo users (local JSON): `admin@demo.com`, `sales@demo.com`, `pricing@demo.com`, `boss@demo.com` — password `demo` (local mode does not enforce password).

API/demo staff defaults (seeded in development): see `backend/app/demo_users.py` — master admin `reachpraburaj@gmail.com`, staff `*@demo.com` / `demo`.

## API mode (Vite + FastAPI)

1. Start FastAPI on `127.0.0.1:8000` (or set `VITE_PROXY_API`).
2. Seed demo users / tenant as needed.
3. Run:

```bash
npm run test:e2e:api
```

This starts Vite with `VITE_USE_BACKEND_API=true` (empty `VITE_API_BASE_URL` → same-origin proxy) and runs specs tagged `@api` (excludes `@demo`).

Optional env:

| Variable | Purpose |
|----------|---------|
| `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD` | Staff login |
| `E2E_PLATFORM_EMAIL` / `E2E_PLATFORM_PASSWORD` | Platform control plane |
| `E2E_PORTAL_EMAIL` / `E2E_PORTAL_PASSWORD` | Client portal |
| `E2E_TENANT_SLUG` | Dev tenant (`default`) |
| `E2E_ALLOW_DESTRUCTIVE=1` | Allow tenant create on staging |
| `E2E_QUOTE_RESPOND_ID` / `E2E_QUOTE_RESPOND_TOKEN` | Public quote respond |
| `E2E_PRICING2_EMAIL` / `E2E_PRICING2_PASSWORD` | Second pricing user (defaults `pricing2@{slug}.demo` / `demo`) |
| `E2E_PORTAL_FLOW_PASSWORD` | Password set after forced change on new portal users |

## Quote-to-invoice journey

Serial `@crm @api` flow: full client (logo URL) → multi-line enquiry with pricing1/pricing2 assignees → two price options each → quotation with **L1 / #1 lowest** confirmed → portal login (view quote) → public `/respond/quotation/:id` accept → invoice from accepted quote → Invoice PDF + BL/MTD PDF magic/`%PDF` checks.

Spec: `e2e/specs/crm/quote-to-invoice-flow.spec.js`

### Prerequisites

1. Backend on `127.0.0.1:8080` (Vite proxies `/api`) with seeded demo staff including **pricing** and **pricing2**.
2. Prefer alpha (or any namespaced demo tenant):

```powershell
$env:E2E_MODE="api"
$env:E2E_TENANT_SLUG="alpha"
# Optional overrides — defaults: sales@alpha.demo / pricing@alpha.demo / pricing2@alpha.demo / demo
```

3. Public quotation respond and invoice document PDF routes must be implemented (not stubbed).

### Run

```bash
npm run test:e2e:api -- e2e/specs/crm/quote-to-invoice-flow.spec.js
# or
npx playwright test e2e/specs/crm/quote-to-invoice-flow.spec.js --grep @api
```

Note: quote **accept is not an in-portal action** — the test asserts the quotation is visible in the portal, then accepts via the public respond link (same as email Accept).

## Stakeholder demo video (`@demo`)

Records a chaptered 1080p reel (always-on video, deliberate pacing) for investor/stakeholder presentations.

### Prerequisites

1. Stack reachable (local Vite+API **or** prod-local HTTPS hosts via `E2E_TENANT_BASE_URL`).
2. Seeded demo tenant with **non-empty** CRM data:
   - At least one client, enquiry (visible to pricing), quotation, and invoice
   - Staff: admin / sales / pricing / boss (see `demo_users.py`)
   - Platform admin (master admin or `E2E_PLATFORM_*`)
3. Client portal user (required for chapter 06):

```bash
docker compose -f docker-compose.prod.yml -f docker-compose.prod.local.yml --env-file .env.prod.local -p lcm-prod \
  exec -T api python scripts/ensure_demo_portal_user.py --slug alpha
# prints E2E_PORTAL_EMAIL / E2E_PORTAL_PASSWORD (default portal@alpha.demo / Demo#Portal2026!)
```

4. Multi-tenant seed notes: [docs/demo-verification-tenants.md](../docs/demo-verification-tenants.md)

### Record (prod-local alpha + default)

```powershell
$env:E2E_TENANT_BASE_URL="https://alpha.exphosted.com:8443"
$env:E2E_PLATFORM_BASE_URL="https://default.exphosted.com:8443"
$env:E2E_TENANT_SLUG="alpha"
$env:E2E_PLATFORM_EMAIL="reachpraburaj@gmail.com"
$env:E2E_PLATFORM_PASSWORD="Lcm#Prabu2026!Secure9"
$env:E2E_PORTAL_EMAIL="portal@alpha.demo"
$env:E2E_PORTAL_PASSWORD="Demo#Portal2026!"
# Defaults if unset: slowMo=900, pause=2800ms (readable on camera)
npm run test:e2e:demo
```

Pacing knobs: `E2E_DEMO_SLOWMO`, `E2E_DEMO_PAUSE_MS`, `E2E_DEMO_HEADING_DWELL_MS`, `E2E_DEMO_TABLE_DWELL_MS`, `E2E_DEMO_MODAL_HOLD_MS`. Outline highlights are **off** unless `E2E_DEMO_HIGHLIGHT=1`.

- Project: `demo-stakeholders` — viewport **1920×1080**, `video: on`, reduced motion, slow theme animation.
- One `.webm` per chapter under `test-results/` (folder names include `01-opening` … `07-platform`).
- Spec: `e2e/specs/demo/stakeholder-tour.spec.js`

### Stitch

```bash
npm run test:e2e:demo:concat
# → demo-stakeholder-tour.mp4 at repo root (requires ffmpeg)
```

Then drop title cards / voiceover from your PPT deck in CapCut/Premiere.

## Staging

```bash
set E2E_BASE_URL=https://your-staging.example
set E2E_ADMIN_EMAIL=...
set E2E_ADMIN_PASSWORD=...
npm run test:e2e:staging
```

(Unix: `export E2E_BASE_URL=...`). No local webServer — hits the remote origin. Runs `@smoke`, `@staging`, and `@remote` tests.

## Focus-group suite (local alpha)

Role-CRUD + commercial journey tagged `@focus`. Archives HTML to `artifacts/focus-group-e2e/`.

```powershell
$env:E2E_BASE_URL="https://alpha.exphosted.com:8443"
$env:E2E_TENANT_SLUG="alpha"
npm run test:e2e:focus
npm run test:e2e:focus:report
```

Specs: `e2e/specs/focus/` plus `quote-to-invoice-flow` (`@focus`). See [docs/focus-group-handoff.md](../docs/focus-group-handoff.md).

## Layout

```
e2e/
  run.mjs              # sets E2E_MODE then invokes Playwright
  global-setup.js
  fixtures/roles.js
  helpers/             # storage, auth, nav, api, demo
  pages/               # Page Object Model
  scripts/             # concat-demo-videos.mjs, run-focus-e2e.mjs, archive-focus-report.mjs
  specs/
    smoke/             # auth, nav, roles
    crm/               # module CRUD + export
    focus/             # @focus role-CRUD for staging gate
    demo/              # @demo stakeholder chapters
    platform/          # @api
    portal/            # @api
    public/            # @api
```

## Tags

| Tag | Meaning |
|-----|---------|
| `@smoke` | Fast critical path |
| `@crm` | CRM module flows |
| `@api` | Requires FastAPI / cookie auth |
| `@demo` | Stakeholder video chapters (demo mode only) |
| `@staging` / `@remote` | Safe to run against remote when env is set |
| `@portal` | Client portal |

## Reports

HTML report: `playwright-report/` (opens on failure locally). Traces/screenshots/videos retained on failure; demo mode always keeps video + screenshots.

## Browsers

Chromium only in v1. To add Firefox/WebKit, extend `projects` in `playwright.config.js`.

## MFA

OTP flows are out of scope unless a test hook exists; skip MFA-gated accounts for automation.
