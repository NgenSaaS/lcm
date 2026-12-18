# Load + pen test go / no-go

Release or design-partner scale-up gate. Complete after load campaign + (internal prep and/or external pen).

## Load

| Criterion | Met? | Evidence |
|-----------|------|----------|
| RoE signed | | [security-roe-load-pen.md](security-roe-load-pen.md) |
| Staging posture locked | | [pilot-production-checklist.md](pilot-production-checklist.md) |
| Smoke + average SLOs passed | | [load-test-reports/](load-test-reports/) |
| Peak passed (if GA / scale-up) | | |
| Soak: no material leak / drift | | |
| `login_429` observed 429 | | |
| Playwright staging smoke green | | `npm run test:e2e:staging` |

**Load decision:** Go / No-go — ____  Date: ____

## Security / pen

| Criterion | Met? | Evidence |
|-----------|------|----------|
| Internal checklist ≥ critical items 1–12, 16–20 | | [security-pentest.md](security-pentest.md) |
| ZAP baseline **and** full filed (no untriaged High+) | | [security-zap-reports/](security-zap-reports/) / [soc2/evidence/vuln-scans/](soc2/evidence/vuln-scans/) / `pentest_reports/` |
| External engagement complete **or** deferred with written risk accept | | [security-pen-engagement-package.md](security-pen-engagement-package.md) |
| **Zero open Critical** | | Findings log |
| **Zero open High** (or waived with exec sign-off) | | |
| Retest of fixed Critical/High done | | |

**Pen decision:** Go / No-go / Conditional — ____  Date: ____

## Combined gate

- [ ] Load **Go**
- [ ] Pen **Go** (or Conditional with listed waivers)
- [ ] No marketing claim of “pentest passed” / SOC 2 unless criteria above and [soc2-prep-checklist.md](soc2-prep-checklist.md) allow

**Final:** Go / No-go — ____  
**Sign-off (eng):** ____  
**Sign-off (product):** ____
