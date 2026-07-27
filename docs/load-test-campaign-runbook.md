# Load test campaign runbook

Execute after [security-roe-load-pen.md](security-roe-load-pen.md) sign-off and staging posture lock.

## 1. Prep

```bash
# Health
curl -sS "$BASE_URL/api/health/ready"

# Seed (API container or local with DATABASE_*)
python backend/scripts/seed_bulk_load_test.py --force --bulk-count 25000

# Optional Python sanity
python backend/scripts/load_test.py --workers 10 --requests 20 --base-url "$BASE_URL"
```

Export credentials:

```bash
export BASE_URL=https://staging.example.com
export LOAD_EMAIL=...
export LOAD_PASSWORD=...
# export TENANT_SLUG=demo   # local/dev only
```

## 2. Ordered profiles

| Step | Command | Notes |
|------|---------|-------|
| 1 | `k6 run … k6/smoke.js` or `./scripts/run-campaign.sh smoke` | Must pass before continuing |
| 2 | `average` | Baseline SLOs |
| 3 | `peak` | |
| 4 | `spike` | Expect some 429 |
| 5 | `soak` | 2h default; `SOAK_DURATION=4h` if needed |
| 6 | `stress` | Once; document break VU |
| 7 | `mixed` | Writes + portal soft checks |
| 8 | `login_429` | Confirm SlowAPI |

Quick day (no soak/stress):

```bash
cd loadtest && ./scripts/run-campaign.sh all-quick
# Windows:
# pwsh ./scripts/run-campaign.ps1 all-quick
```

## 3. Monitor

- API CPU/RAM, PgBouncer client count, Redis memory
- WeasyPrint if PDF included later
- `/api/health/ready` every few minutes during soak

## 4. Report

1. Copy [load-test-report-TEMPLATE.md](load-test-report-TEMPLATE.md) → `docs/load-test-reports/YYYY-MM-DD.md` (create folder as needed).
2. Attach `loadtest/results/<stamp>/*-summary.json`.
3. Run Playwright: `E2E_BASE_URL=$BASE_URL npm run test:e2e:staging`.
4. Update [load-pen-go-no-go.md](load-pen-go-no-go.md) load section.

## 5. If SLOs fail

See plan A5 / [performance.md](performance.md): workers × pool vs PgBouncer, cache TTLs, isolate PDF load.
