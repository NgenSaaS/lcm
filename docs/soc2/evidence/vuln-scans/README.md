# Vulnerability scan evidence (SOC 2 prep)

**Prep evidence only — not a SOC 2 Type I/II attestation or auditor report.**

## What belongs here

| Artifact | Source | Naming |
|----------|--------|--------|
| ZAP baseline HTML | `scripts/zap-baseline.sh` or compose | `YYYY-MM-DD-zap-baseline.html` |
| ZAP full-scan HTML | `scripts/zap-full-scan.sh` / `docker compose … --profile scan` | `YYYY-MM-DD-zap-full.html` |
| Dependency / CI audits | Bandit, pip-audit, npm audit exports | `YYYY-MM-DD-*-audit.*` |

Working copies also land in repo-root `pentest_reports/` (gitignored). Prefer a **dated copy** here for the evidence tree.

## Control mapping (prep)

| Trust Services / control theme | How this folder supports it |
|--------------------------------|-----------------------------|
| CC7.1 — detect vulnerabilities | Periodic ZAP baseline/full + CI dependency scans |
| CC7.2 — evaluate / remediate | Triage High+ into `../pentest/remediations.md` or tickets; SLA in vulnerability-management policy |
| CC9.2 (matrix) | Link scan paths from [../control-matrix.md](../control-matrix.md) when filing |

## How to run (local prod-posture)

1. Start SaaS: `docker compose -f docker-compose.prod.yml -f docker-compose.prod.local.yml --env-file .env.prod.local -p lcm-prod up -d`
2. Full scan: `./scripts/zap-full-scan.sh` (default target `http://web` on `lcm-prod_default`)
3. Fill [../templates/scan-load-summary.md](../templates/scan-load-summary.md)
4. Update [../../../security-pentest.md](../../../security-pentest.md) checklist #21 and [../../../load-pen-go-no-go.md](../../../load-pen-go-no-go.md)

## Do not

- Claim “SOC 2 compliant” from these files alone
- Treat ZAP full scan as a substitute for an external CREST (or equivalent) engagement
- Commit production secrets, live JWTs, or customer PII
