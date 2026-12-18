# SOC 2 Type I preparation pack — Logistics CRM (LCM)

**Status:** Engineering draft for auditor / diligence readiness  
**Attestation:** **None.** Do not claim “SOC 2 certified,” display SOC badges, or imply an examination is complete.

This pack supports a future **SOC 2 Type I** examination (design of controls as of a point in time). **Type II** (operating effectiveness over a period) requires filled evidence under [`evidence/`](evidence/) after an observation window.

Counsel and ops must review policies before circulating to customers.

## Scope (proposed)

| Item | Value |
|------|--------|
| System | Logistics CRM multi-tenant SaaS (staff CRM, client portal, platform control plane) |
| Trust Services Criteria | **Security** (CC1–CC9) required; **Availability** and **Confidentiality** included |
| Optional later | Privacy, Processing Integrity |
| Examination period (Type I) | TBD — set with auditor |
| In-scope environments | Production and production-posture staging used for customer data |
| Out of scope | Local developer workstations, third-party payment processor infrastructure, customer on-prem systems |

## How to use this pack

1. Read [`system-description.md`](system-description.md) — system boundary for the auditor.
2. Walk [`control-matrix.md`](control-matrix.md) — TSC → LCM control → evidence path.
3. Policies under [`policies/`](policies/) state **what** must be true; procedures under [`procedures/`](procedures/) state **how**.
4. Drop operating evidence into [`evidence/`](evidence/) (access reviews, backup drills, CI scan exports, signed policy PDFs).
5. Attach external pen test under [`evidence/pentest/`](evidence/pentest/) when available (placeholder now).

## Related product docs (do not duplicate)

| Doc | Role |
|-----|------|
| [../security-overview.md](../security-overview.md) | Technical controls narrative |
| [../security-faq.md](../security-faq.md) | Customer diligence FAQ |
| [../multitenancy.md](../multitenancy.md) | Tenant isolation model |
| [../backup-restore.md](../backup-restore.md) | Backup / RPO / RTO |
| [../legal/](../legal/) | Privacy, DPA, ToS, AUP, subprocessors |
| [../security-pentest.md](../security-pentest.md) | Pen scope + findings log |
| [../soc2-prep-checklist.md](../soc2-prep-checklist.md) | Top-level readiness tracker |

## Explicit non-claims

- This folder is **not** a SOC 2 report.
- Presence of policies ≠ operating effectiveness.
- Pen test results are **not** attached until placed in `evidence/pentest/`.
