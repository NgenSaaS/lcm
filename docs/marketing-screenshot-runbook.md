# Marketing screenshot runbook

Regenerate HD product images for [ngensaas.shop](https://ngensaas.shop) from the **real web app** (not SVG wireframes or stock workflow photos).

## When to re-capture

- Major UI refresh (layout, sidebar, tables, portal)
- New modules visible on landing (pricing, dashboard)
- Before a marketing launch or ad campaign

## 1. Prepare demo tenant (alpha)

Requires API backend on `127.0.0.1:8080` and seeded alpha tenant:

```bash
# Prod-local stack (see docs/demo-verification-tenants.md)
docker compose -f docker-compose.prod.yml -f docker-compose.prod.local.yml \
  --env-file .env.prod.local -p lcm-prod --profile seed run --rm demo-seed

# Or thin Rust seed
cd backend-rs && DATABASE_URL=postgres://... cargo run -p lcm-seed
```

Verify routes have data:

| Route | User |
|-------|------|
| `/enquiries`, `/quotations`, `/invoices`, `/clients` | `sales@alpha.demo` / `demo` |
| `/portal/quotations` | `portal@alpha.demo` / `Demo#Portal2026!` |

Set tenant branding to NgenSaaS defaults in Platform if captures should match apex marketing.

## 2. Capture (Playwright)

**Staff only (local JSON CRM — no portal):**

```bash
npm run marketing:capture
npm run marketing:optimize-images
```

**Full capture (API + alpha + portal):**

```bash
set CAPTURE_USE_API=1
set E2E_TENANT_SLUG=alpha
set E2E_PORTAL_EMAIL=portal@alpha.demo
set E2E_PORTAL_PASSWORD=Demo#Portal2026!
npm run marketing:capture
npm run marketing:optimize-images
```

Raw PNGs land in `artifacts/marketing-capture/`. Optimized assets land in `public/images/marketing/`.

## 3. Wire-up check

- [`src/config/marketingImages.js`](../src/config/marketingImages.js) — paths and dimensions
- Landing hero, `#workspace` carousel, services grid, hero product tabs
- `index.html` + `MARKETING_META.ogImage` → `/images/marketing/og-share.png`

## 4. QA checklist

- [ ] Desktop hero readable with gradient overlay
- [ ] Retina tabs sharp (`@2x` WebP)
- [ ] No real customer PII in screenshots (demo names only)
- [ ] Lighthouse LCP — hero WebP under ~400KB
- [ ] Commit `public/images/marketing/**` + config; deploy; verify live URLs

## 5. Do not

- Run `marketing:capture` in CI on every PR (flaky login/timing)
- Fabricate portal UI from staff screens without labeling
- Hotlink external image URLs at runtime
