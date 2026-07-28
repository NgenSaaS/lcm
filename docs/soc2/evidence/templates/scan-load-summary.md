# Scan + load campaign summary (template)

**Status:** Prep evidence only — **not** a SOC 2 attestation, **not** a substitute for external penetration testing.

Copy to `docs/soc2/evidence/vuln-scans/YYYY-MM-DD-scan-load-summary.md` (and/or attach k6 notes under `load-test-reports/`) after each campaign.

| Field | Value |
|-------|-------|
| Date (UTC) | |
| Git SHA / image tags | |
| Target base URL | e.g. `http://web` / staging HTTPS |
| RoE signed | [ ] [security-roe-load-pen.md](../../../security-roe-load-pen.md) |
| Environment posture locked | [ ] OpenAPI off, Redis healthy, etc. |

## ZAP (OWASP)

| Item | Result |
|------|--------|
| Baseline report path | |
| Full-scan report path | |
| Critical / High count (untriaged) | |
| Triage notes / tickets | |

## Load (k6)

| Profile | Pass? | Summary JSON / report |
|---------|-------|------------------------|
| smoke | | |
| average (if run) | | |
| login_429 (expects 429) | | |
| peak / soak (if run) | | |

## Control evidence links (prep)

| Theme | Evidence path |
|-------|---------------|
| CC7.1 vuln detect | `docs/soc2/evidence/vuln-scans/` |
| Capacity / reliability | `load-test-reports/` + [load-pen-go-no-go.md](../../../load-pen-go-no-go.md) |

## Decisions

- Load go/no-go: ____
- Pen prep go/no-go: ____
- Marketing / SOC claims: **none** until auditor + [soc2-prep-checklist.md](../../../soc2-prep-checklist.md) allow

**Sign-off (eng):** ____  
**Date:** ____
