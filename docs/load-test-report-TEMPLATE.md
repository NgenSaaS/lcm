# Load test report template

Copy to `docs/load-test-reports/YYYY-MM-DD.md` or attach under `loadtest/results/<stamp>/REPORT.md`.

## Metadata

| Field | Value |
|-------|-------|
| Date (UTC) | |
| Executor | |
| Base URL | |
| Git SHA / image tags | |
| Compose / workers (`UVICORN_WORKERS`) | |
| Seed (`DEMO_BULK_COUNT`) | |
| k6 version | |
| RoE ack | [security-roe-load-pen.md](security-roe-load-pen.md) |

## Environment posture

| Check | Pass? |
|-------|-------|
| `/api/health/ready` 200 | |
| Redis OK | |
| Rate limits on | |
| OpenAPI docs off (`ENVIRONMENT=production`) | |

## Results by profile

| Profile | Duration / VU | Error rate | List p95 | Shell p95 | 429 count | 5xx count | Pass? |
|---------|---------------|------------|----------|-----------|-----------|-----------|-------|
| Smoke | 5 VU / 2m | | | | | | |
| Average | →50 / 15m | | | | | | |
| Peak | →120 / 10m | | | | | | |
| Spike | →200 | | | | | | |
| Soak | 35 VU / 2–4h | | | | | | |
| Stress | break VU=___ | | | | | | |
| Mixed | | | | | | | |
| Login 429 | observed 429? Y/N | | | | | | |

### SLO reference (initial)

- Smoke: error &lt; 1%, list p95 &lt; 500 ms  
- Average: error &lt; 1%, list p95 &lt; 800 ms, shell p95 &lt; 400 ms  
- Peak: error &lt; 2%, list p95 &lt; 1.5 s  
- Soak: error &lt; 1%, p95 drift &lt; 20%  

## Observations

- Bottleneck (API CPU / PgBouncer / Redis / WeasyPrint):
- Pool formula vs break point ([performance.md](performance.md)):
- Anomalies:

## Follow-ups

| Action | Owner | Due |
|--------|-------|-----|
| | | |

## Post-load functional smoke

| Check | Pass? |
|-------|-------|
| `npm run test:e2e:staging` (or smoke) | |
| Portal spot-check | |
| Login + list CRM | |

## Go / no-go (load only)

- [ ] SLOs met for smoke + average (+ peak if GA-bound)
- [ ] No unresolved resource leak from soak
- [ ] Functional smoke green  

**Decision:** Go / No-go — ________  **Sign-off:** ________
