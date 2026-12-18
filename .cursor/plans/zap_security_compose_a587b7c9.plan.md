---
name: ZAP security compose
overview: Extend the security compose into an OWASP ZAP + k6 evidence pipeline that produces industry-standard scan/load artifacts filed under SOC 2 prep evidence folders—without claiming SOC 2 attestation or replacing an external CREST pen test.
todos:
  - id: add-security-compose
    content: Create docker-compose.security.yml with ZAP WebSwing, localhost ports, external lcm-prod_default, ./pentest_reports volume
    status: completed
  - id: gitignore-reports
    content: Add pentest_reports/.gitkeep and gitignore scan artifacts
    status: completed
  - id: zap-full-automation
    content: Add ZAP full/API automation service + scripts that write dated HTML/JSON into pentest_reports and copy into docs/soc2/evidence/vuln-scans
    status: completed
  - id: k6-security-compose
    content: Add grafana/k6 service on lcm-prod_default with smoke/average/login_429 profiles writing to load-test-reports
    status: completed
  - id: soc2-evidence-pack
    content: Add evidence summary template + runbook steps mapping ZAP/k6 outputs to SOC 2 CC controls (prep only, no attestation claim)
    status: completed
isProject: false
---

# Security evidence pipeline (ZAP + k6 + SOC 2 prep)

## Honest scope lock (non-negotiable)

| Ask | What we will deliver | What we will **not** claim |
|-----|----------------------|----------------------------|
| Industry-standard pen | OWASP ZAP **baseline + full** scans (WSTG-aligned tooling), filed + triaged into existing checklists | “Production-grade CREST pentest passed” or marketing “pentest certified” |
| Load tests | Existing **k6** suite from [`loadtest/`](loadtest/) run via Compose against `web`/`api` on `lcm-prod_default` | ZAP-as-load-tester (ZAP is not a load tool) |
| SOC 2 results | Dated **control evidence** under [`docs/soc2/evidence/`](docs/soc2/evidence/) (vuln-scans + load notes) per [`evidence-collection-runbook.md`](docs/soc2/procedures/evidence-collection-runbook.md) | SOC 2 Type I/II **attestation**, SOC badge, or auditor opinion |

SOC 2 attestation still requires an independent CPA/auditor. External pen still uses [`docs/security-pen-engagement-package.md`](docs/security-pen-engagement-package.md). This work strengthens **prep evidence** for vulnerability management and capacity testing controls.

```mermaid
flowchart TB
  App[lcm-prod stack]
  ZAP_GUI[ZAP WebSwing GUI]
  ZAP_Auto[ZAP full/API scan job]
  K6[k6 load profiles]
  Reports[pentest_reports + load-test-reports]
  SOC[docs/soc2/evidence vuln-scans]
  Gate[load-pen-go-no-go.md]
  App --> ZAP_GUI
  App --> ZAP_Auto
  App --> K6
  ZAP_GUI --> Reports
  ZAP_Auto --> Reports
  K6 --> Reports
  Reports --> SOC
  Reports --> Gate
```

## Already done

- [`docker-compose.security.yml`](docker-compose.security.yml) — ZAP WebSwing on `127.0.0.1:8080` / `8090`, network `lcm-prod_default`, volume `./pentest_reports`
- `pentest_reports/.gitkeep` + `.gitignore` for scan artifacts

## Phase 1 — Production-grade *automated* ZAP (not GUI-only)

Add a second Compose profile/service (same file, profile `scan`) that runs headless industry scripts from the official image:

- `zap-baseline.py` — quick regression (keeps [`scripts/zap-baseline.sh`](scripts/zap-baseline.sh) behavior)
- `zap-full-scan.py` — deeper active scan (longer; staging/local-prod-posture only per RoE)

Concrete deliverables:

1. Extend [`docker-compose.security.yml`](docker-compose.security.yml) with service `zap-full` (profile `scan`):
   - image `ghcr.io/zaproxy/zaproxy:stable`
   - network `lcm-prod_default`
   - volume `./pentest_reports:/zap/wrk:rw`
   - target env `ZAP_TARGET` default `https://web` (or `http://web` if TLS trust blocks)
   - command writes dated HTML under `/zap/wrk`
2. Add [`scripts/zap-full-scan.sh`](scripts/zap-full-scan.sh) (and thin Windows-friendly note in comment) mirroring baseline script, `OUT_DIR=pentest_reports`.
3. After scan, copy/redact-named artifact into `docs/soc2/evidence/vuln-scans/YYYY-MM-DD-zap-full.html` (or document manual copy step in runbook if binary large — prefer scripted copy).
4. Tick guidance in [`docs/security-pentest.md`](docs/security-pentest.md) checklist #21 extended to “baseline **and** full filed.”

RoE constraints unchanged: no live customer production; staging keys only ([`docs/security-roe-load-pen.md`](docs/security-roe-load-pen.md)).

## Phase 2 — Load tests in the same security compose

ZAP does not replace k6. Add service `k6` (profile `load`) to [`docker-compose.security.yml`](docker-compose.security.yml):

- image `grafana/k6`
- network `lcm-prod_default`
- mount `./loadtest:/scripts:ro` and `./load-test-reports:/reports`
- env: `BASE_URL=https://web` (or http), `LOAD_EMAIL` / `LOAD_PASSWORD` from env file (never commit secrets)
- default one-shot: `k6 run --out json=/reports/smoke-$(date).json /scripts/k6/smoke.js`
- documented follow-ons: `average.js`, `login_429.js` (pen checklist item #2)

Ensure `load-test-reports/` is gitignored like pentest reports (keep `.gitkeep` if needed). Align naming with [`docs/load-pen-go-no-go.md`](docs/load-pen-go-no-go.md).

## Phase 3 — SOC 2 *prep* evidence pack (not certification)

Add [`docs/soc2/evidence/vuln-scans/README.md`](docs/soc2/evidence/vuln-scans/README.md) (or extend evidence README) with:

- How to file ZAP HTML/JSON + k6 JSON summaries
- Control mapping table, e.g.:
  - **CC7.1 / vuln mgmt** ← ZAP baseline/full + dependency audits
  - **CC7.2** ← triage notes linking to remediations
  - **A1 / capacity** (if used) ← k6 smoke/average/soak summaries
- Explicit banner: **Prep evidence only — not a SOC 2 report**

Add [`docs/soc2/evidence/YYYY-MM-DD-scan-load-summary.md`](docs/soc2/procedures/evidence-collection-runbook.md) template section (or a small `docs/soc2/evidence/templates/scan-load-summary.md`) filled after each campaign: target host, git SHA, ZAP severity counts, k6 SLO pass/fail, link to go/no-go.

Update [`docs/soc2/policies/vulnerability-management-policy.md`](docs/soc2/policies/vulnerability-management-policy.md) one line if needed: full scan + evidence path `pentest_reports` / `evidence/vuln-scans`.

**Do not** add SOC badges, “compliant” marketing copy, or auto-generated fake auditor letters.

## Operator commands (locked)

```bash
# Interactive ZAP UI (existing)
docker compose -f docker-compose.security.yml up -d

# Automated deeper ZAP full scan
docker compose -f docker-compose.security.yml --profile scan run --rm zap-full

# k6 smoke (extend env for credentials)
docker compose -f docker-compose.security.yml --profile load run --rm k6
```

## Out of scope

- Purchasing/scheduling the external CPA SOC 2 exam or CREST firm
- Claiming attestation from tooling output
- Writing custom exploit PoCs / attack payloads beyond stock ZAP scanners
- Attaching to the dev `lcm_network` stack
- Using ZAP as a substitute for k6 soak/stress
