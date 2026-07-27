# Playwright E2E

Industry-style frontend suite with Page Objects, role credentials, and three targets.

## Quick start (local JSON CRM — no backend)

```bash
npx playwright install chromium
npm run test:e2e
npm run test:e2e:smoke
npm run test:e2e:ui
```

Default mode (`E2E_MODE=local`) starts Vite with `VITE_LOCAL_CRM_ONLY=true` and runs all specs **except** those tagged `@api` / `@staging`.

Demo users (local): `admin@demo.com`, `sales@demo.com`, `pricing@demo.com`, `boss@demo.com` — password `demo` (local mode does not enforce password).

## API mode (Vite + FastAPI)

1. Start FastAPI on `127.0.0.1:8000`.
2. Seed demo users / tenant as needed.
3. Run:

```bash
npm run test:e2e:api
```

This starts Vite with `VITE_USE_BACKEND_API=true` (empty `VITE_API_BASE_URL` → same-origin proxy) and runs specs tagged `@api`.

Optional env:

| Variable | Purpose |
|----------|---------|
| `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD` | Staff login |
| `E2E_PLATFORM_EMAIL` / `E2E_PLATFORM_PASSWORD` | Platform control plane |
| `E2E_PORTAL_EMAIL` / `E2E_PORTAL_PASSWORD` | Client portal |
| `E2E_TENANT_SLUG` | Dev tenant (`default`) |
| `E2E_ALLOW_DESTRUCTIVE=1` | Allow tenant create on staging |
| `E2E_QUOTE_RESPOND_ID` / `E2E_QUOTE_RESPOND_TOKEN` | Public quote respond |

## Staging

```bash
set E2E_BASE_URL=https://your-staging.example
set E2E_ADMIN_EMAIL=...
set E2E_ADMIN_PASSWORD=...
npm run test:e2e:staging
```

(Unix: `export E2E_BASE_URL=...`). No local webServer — hits the remote origin. Runs `@smoke`, `@staging`, and `@remote` tests.

## Layout

```
e2e/
  run.mjs              # sets E2E_MODE then invokes Playwright
  global-setup.js
  fixtures/roles.js
  helpers/             # storage, auth, nav, api
  pages/               # Page Object Model
  specs/
    smoke/             # auth, nav, roles
    crm/               # module CRUD + export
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
| `@staging` / `@remote` | Safe to run against remote when env is set |
| `@portal` | Client portal |

## Reports

HTML report: `playwright-report/` (opens on failure locally). Traces/screenshots/videos retained on failure.

## Browsers

Chromium only in v1. To add Firefox/WebKit, extend `projects` in `playwright.config.js`.

## MFA

OTP flows are out of scope unless a test hook exists; skip MFA-gated accounts for automation.
