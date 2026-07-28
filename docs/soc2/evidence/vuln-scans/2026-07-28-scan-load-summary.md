# Scan + load campaign summary — 2026-07-28

**Status:** Prep evidence only — **not** a SOC 2 attestation, **not** a substitute for external CREST pen testing.

| Field | Value |
|-------|-------|
| Date (UTC) | 2026-07-28 |
| Git SHA | `37215a2` |
| Target | ZAP: `http://web` (default tenant Host); k6: `http://alpha.exphosted.com` → `lcm-prod-web-1` on `lcm-prod_default` |
| Stack | `docker compose -p lcm-prod` + `docker-compose.security.yml` (ZAP WebSwing) |
| RoE | Local prod-posture / own stack only ([security-roe-load-pen.md](../../../security-roe-load-pen.md)) |

## ZAP (OWASP full scan)

| Item | Result |
|------|--------|
| Working report | `pentest_reports/zap-full-20260728T080421Z.html` |
| Evidence copy | `docs/soc2/evidence/vuln-scans/2026-07-28-zap-full.html` |
| FAIL-NEW | **0** |
| WARN-NEW | **4** rule families (see below) |
| PASS | 137 |

WARN-NEW (triage — not Critical Fail):

1. Server Leaks Version Information via `Server` header [10036]
2. CSP: Wildcard Directive [10055]
3. Bypassing 403 [40038] (×1)
4. Cross-Origin-Resource-Policy Header Missing or Invalid [90004]

No FAIL-NEW / active Critical from this automated full scan. Authenticated grey-box and external engagement still required for production-grade pen claims.

## Load (k6)

| Profile | Pass? | Summary JSON |
|---------|-------|----------------|
| smoke (alpha tenant) | **Pass** — checks 100%, http_req_failed 0%, p95 ~65ms | `load-test-reports/k6-smoke-20260728T080909Z.json` |
| login_429 | **Pass** — rate-limit check met (~99.5% preferred 429 under storm) | `load-test-reports/k6-login_429-20260728T081216Z.json` |
| smoke (default `http://web` + `admin@demo.com`/`demo`) | Fail — invalid credentials (default seed password not matching prod DB) | `load-test-reports/k6-smoke-20260728T080443Z.json` |

## Control evidence links (prep)

| Theme | Evidence path |
|-------|---------------|
| CC7.1 vuln detect | `docs/soc2/evidence/vuln-scans/2026-07-28-zap-full.html` |
| Capacity / abuse throttle | `load-test-reports/k6-*.json` + checklist #2 in [security-pentest.md](../../../security-pentest.md) |

## Decisions

- Load go/no-go (smoke + login_429): **Go** (alpha Host)
- Pen prep (ZAP full, 0 FAIL): **Conditional Go** — triage 4 WARN families; schedule external firm for grey-box
- Marketing / SOC claims: **none**

**UI:** ZAP WebSwing at http://localhost:8080/zap (container `logistics-crm-zap-1`)

**Sign-off (eng):** automated campaign 2026-07-28  
**Date:** 2026-07-28
