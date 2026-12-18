# Load testing (k6)

Industry-standard HTTP load tests for Logistics CRM. Prefer **Bearer** tokens (CSRF not required).

**Target:** staging / production-posture only — see [docs/security-roe-load-pen.md](../docs/security-roe-load-pen.md).

## Prerequisites

1. Staging API reachable (`BASE_URL`, e.g. `https://demo.example.com` or `http://127.0.0.1:8000`).
2. Redis + Postgres healthy: `GET /api/health/ready`.
3. Seed volume (optional but recommended):

```bash
# inside API container or with DATABASE_* set
python backend/scripts/seed_bulk_load_test.py --force --bulk-count 25000
```

4. Install [k6](https://k6.io/docs/get-started/installation/) **or** use Docker: `docker pull grafana/k6`.
5. Credentials (password login — `AUTH_ALLOW_EMAIL_ONLY=false` on prod posture):

```bash
export BASE_URL=https://your-staging.example.com
export LOAD_EMAIL=admin@demo.com
export LOAD_PASSWORD='your-strong-password'
# Optional tenant header for local/dev only:
# export TENANT_SLUG=demo
```

## Scenarios

| Script | Purpose |
|--------|---------|
| `k6/smoke.js` | 5 VU, 2 min — gate before larger runs |
| `k6/doc_extract_smoke.js` | Document ingest: 5 VU, 2 min upload (LLM **disabled**) + zip-bomb 400. **Not** part of peak/soak. Gate: no 5xx; p95 &lt; 2s on the upload tag |
| `k6/average.js` | Ramp 0→50 VU, 15 min |
| `k6/peak.js` | Ramp to 120 VU, 10 min |
| `k6/spike.js` | 10→200 VU spike |
| `k6/soak.js` | 35 VU, 2 h (override with `SOAK_DURATION`) |
| `k6/stress.js` | Push past peak; document break point |
| `k6/login_429.js` | Login storm — expects eventual **429** |
| `k6/mixed.js` | Weighted mix (bootstrap / lists / light write / portal soft) |
| `k6/multi_tenant_concurrent.js` | **Multi-tenant**: staff + portal VUs on alpha/bravo/charlie Hosts in parallel (`MULTI_PROFILE` incl. `prod_peak` / `prod_soak` / `prod_stress`) |
| `k6/portal_burst.js` | Portal-only concurrent across tenants (real `portal@` JWT) |

### Multi-tenant campaign (production-posture Hosts)

Reports write to **`D:\E2E-Reports\loadtest\{stamp}\`** (override with `LOADTEST_REPORTS_DIR`).

**Docker note (Windows):** hosts file maps `*.exphosted.com` → `127.0.0.1`. When using `grafana/k6` in Docker, `run-campaign.ps1` adds `--add-host={slug}.{ROOT_DOMAIN}:host-gateway` so the container reaches local `lcm-prod` on the host. Override with `K6_DOCKER_HOST_IP` if needed.

```powershell
$env:LOADTEST_REPORTS_DIR = "D:/E2E-Reports/loadtest"
$env:ROOT_DOMAIN = "exphosted.com"
$env:WEB_HTTPS_PORT = "8443"
$env:TENANTS = "alpha,bravo,charlie"
$env:BASE_URL = "https://alpha.exphosted.com:8443"
$env:LOAD_EMAIL = "admin@alpha.demo"
$env:LOAD_PASSWORD = "Demo#Verify2026!"
# Capacity profiles: raise/disable RATE_LIMIT_* on the stack (shared IP keys the limiter).
# Keep limits ON when running login_429.
powershell -File ./scripts/run-campaign.ps1 all-multi-quick
# Full (adds stress + 30m soak):
# powershell -File ./scripts/run-campaign.ps1 all-multi
# Production-sizing (~200 VU peak, 30m soak, stress-to-break + docker stats):
# $env:SOAK_DURATION = "30m"; $env:CREATE_ENQUIRY = "0"
# # Disable rate limits for capacity, then:
# powershell -File ./scripts/run-campaign.ps1 all-multi-prod

# Regenerate HTML/MD from an existing stamp folder:
node ./scripts/generate-report.mjs --dir "D:/E2E-Reports/loadtest/<stamp>"
```

Open `D:\E2E-Reports\loadtest\overall-summary.html` or `{stamp}\overall-summary.html`.

Persona defaults: `sales@{slug}.demo` / `demo`, `portal@{slug}.demo` / `Demo#Portal2026!`.

## Run examples

```bash
cd loadtest
k6 run -e BASE_URL="$BASE_URL" -e LOAD_EMAIL="$LOAD_EMAIL" -e LOAD_PASSWORD="$LOAD_PASSWORD" k6/smoke.js
k6 run -e BASE_URL="$BASE_URL" -e LOAD_EMAIL="$LOAD_EMAIL" -e LOAD_PASSWORD="$LOAD_PASSWORD" k6/doc_extract_smoke.js


# Docker equivalent:
docker run --rm -v "${PWD}:/scripts" -e BASE_URL -e LOAD_EMAIL -e LOAD_PASSWORD \
  grafana/k6 run /scripts/k6/smoke.js

# Same network as local prod-posture (lcm-prod_default):
LOAD_EMAIL=... LOAD_PASSWORD=... ./scripts/k6-security-load.sh
# K6_SCRIPT=k6/average.js or k6/login_429.js
```

Orchestrated campaign (writes dated stub report):

```bash
# PowerShell / bash — see docs/load-test-campaign-runbook.md
./scripts/run-campaign.sh smoke    # or: pwsh ./scripts/run-campaign.ps1 smoke
```

## SLOs (initial thresholds in scripts)

| Profile | Error rate | List p95 | Shell p95 |
|---------|------------|----------|-----------|
| Smoke | &lt; 1% | &lt; 500 ms | &lt; 400 ms |
| Average | &lt; 1% | &lt; 800 ms | &lt; 400 ms |
| Peak | &lt; 2% | &lt; 1500 ms | &lt; 800 ms |
| Soak | &lt; 1% | drift &lt; 20% vs first 15 min | — |

Tune after first baseline; update [docs/load-test-report-TEMPLATE.md](../docs/load-test-report-TEMPLATE.md).

## Monitoring during runs

- `GET /api/health/ready`
- API / Postgres / Redis / WeasyPrint resource use
- Ratio of **429** (expected under abuse) vs **5xx** (failure)

## CI

Optional manual workflow: [`.github/workflows/load-k6.yml`](../.github/workflows/load-k6.yml) (`workflow_dispatch`).
