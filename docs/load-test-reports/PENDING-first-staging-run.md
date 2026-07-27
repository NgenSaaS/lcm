# Placeholder campaign record

Use this file after the first real staging run. Until then, execute [load-test-campaign-runbook.md](../load-test-campaign-runbook.md) and replace this content.

## Status

| Item | Status |
|------|--------|
| Seed bulk | Pending on staging (`seed_bulk_load_test.py`) |
| Smoke / average / peak / spike / soak / stress / mixed / login_429 | **Scripts ready** in `loadtest/k6/` (validated with `grafana/k6` Docker image) |
| First staging metrics | Pending — needs `BASE_URL` + credentials |
| Report filled from template | Pending |

## How to complete

```bash
cd loadtest
export BASE_URL=... LOAD_EMAIL=... LOAD_PASSWORD=...
./scripts/run-campaign.sh all-quick   # then soak/stress separately
# or Docker:
# docker run --rm -v "$PWD:/scripts" -e BASE_URL -e LOAD_EMAIL -e LOAD_PASSWORD grafana/k6 run /scripts/k6/smoke.js
```

Copy metrics into [../load-test-report-TEMPLATE.md](../load-test-report-TEMPLATE.md) and rename this file to `YYYY-MM-DD.md`. Update [../load-pen-go-no-go.md](../load-pen-go-no-go.md).
