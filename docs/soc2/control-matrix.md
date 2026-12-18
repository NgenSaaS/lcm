# Control matrix — AICPA Trust Services Criteria → LCM

**Examination type:** SOC 2 Type I (design) — draft  
**As-of:** 27 July 2026  
**Legend:** Evidence may be **Code**, **Policy**, **Procedure**, or **Ops** (artifact under `evidence/`).

Security (CC) is in scope. Availability (A) and Confidentiality (C) are included. Privacy / Processing Integrity are **out of Type I scope** unless expanded later.

---

## CC1 — Control environment

| ID | Control statement | Owner | Freq | Evidence |
|----|-------------------|-------|------|----------|
| CC1.1 | Management establishes information security accountability via approved policies | Eng lead / Mgmt | Annual | [policies/information-security-policy.md](policies/information-security-policy.md); `evidence/policies-approvals/` |
| CC1.2 | Security roles are defined (platform admin, tenant admin, incident owner) | Eng / Ops | Annual | system-description §4; [../support-severity.md](../support-severity.md) |

## CC2 — Communication and information

| ID | Control statement | Owner | Freq | Evidence |
|----|-------------------|-------|------|----------|
| CC2.1 | Security expectations communicated to staff and customers | Ops | As needed | [../security-faq.md](../security-faq.md); [../legal/](../legal/) |
| CC2.2 | System description maintained for examinations | Eng | Per exam | [system-description.md](system-description.md) |

## CC3 — Risk assessment

| ID | Control statement | Owner | Freq | Evidence |
|----|-------------------|-------|------|----------|
| CC3.1 | Risks to security of the system are identified (tenancy, auth, integrations) | Eng | Annual / major change | [../security-overview.md](../security-overview.md); [../security-roe-load-pen.md](../security-roe-load-pen.md) |
| CC3.2 | Vendor / subprocessor risk tracked | Ops / Counsel | Quarterly | [../legal/subprocessors.md](../legal/subprocessors.md); vendor policy |

## CC4 — Monitoring

| ID | Control statement | Owner | Freq | Evidence |
|----|-------------------|-------|------|----------|
| CC4.1 | Health and dependency readiness monitored (`/api/health`, `/api/health/ready`) | Ops | Continuous | Code: `backend/app/api/health.py`; optional Sentry |
| CC4.2 | Structured request logging with tenant context when resolved | Eng | Continuous | Code: middleware + logging_config; `evidence/logging-monitoring/` |

## CC5 — Control activities

| ID | Control statement | Owner | Freq | Evidence |
|----|-------------------|-------|------|----------|
| CC5.1 | Changes deployed via reviewed PRs and CI | Eng | Per change | change-management policy; `evidence/change-tickets/` |
| CC5.2 | Production secrets not committed; strong JWT/CORS in production | Eng / Ops | Continuous | [../pilot-production-checklist.md](../pilot-production-checklist.md); config validators |

## CC6 — Logical and physical access

| ID | Control statement | Owner | Freq | Evidence |
|----|-------------------|-------|------|----------|
| CC6.1 | Unique user IDs; password policy; optional MFA/OIDC | Eng | Continuous | Code: auth, password_policy, mfa, oidc |
| CC6.2 | Sessions use httpOnly cookies + CSRF; JWT denylist on logout; fail-closed denylist in production | Eng | Continuous | Code: auth_cookies, middleware CSRF, token_denylist |
| CC6.3 | RBAC separates platform, staff roles, and portal | Eng | Continuous | Code: `deps.py`; portal vs staff routes |
| CC6.4 | Tenant isolation via JWT claims + Postgres RLS | Eng | Continuous | [../multitenancy.md](../multitenancy.md); Alembic RLS policies |
| CC6.5 | Access reviewed periodically; joiner/mover/leaver | Ops | Quarterly | [procedures/access-review-procedure.md](procedures/access-review-procedure.md); `evidence/access-reviews/` |
| CC6.6 | API keys and webhook secrets protected; signatures verified | Eng | Continuous | Code: trust_settings, freight/Stripe webhooks |
| CC6.7 | Infrastructure access limited to operators (SSH/VPS); Postgres/Redis not publicly exposed in prod compose | Ops | Continuous | deploy docs; production checklist |

## CC7 — System operations

| ID | Control statement | Owner | Freq | Evidence |
|----|-------------------|-------|------|----------|
| CC7.1 | Incidents classified and escalated per severity model | Ops | Per incident | [../support-severity.md](../support-severity.md); incident-response policy |
| CC7.2 | Rate limiting on login and APIs | Eng | Continuous | Code: SlowAPI / Redis |
| CC7.3 | Audit events recorded for auth, settings, CRM mutations, platform ops | Eng | Continuous | Code: audit service + APIs |
| CC7.4 | Privacy export/delete jobs available to authorized roles | Eng | On request | Code: privacy_jobs; trust_settings |

## CC8 — Change management

| ID | Control statement | Owner | Freq | Evidence |
|----|-------------------|-------|------|----------|
| CC8.1 | Application changes require review and automated tests where applicable | Eng | Per PR | CI workflows; change-management policy |
| CC8.2 | Database changes via Alembic migrations | Eng | Per release | `backend/alembic/` |
| CC8.3 | Emergency changes documented retrospectively | Eng | As needed | `evidence/change-tickets/` |

## CC9 — Risk mitigation (vendors / business disruptions)

| ID | Control statement | Owner | Freq | Evidence |
|----|-------------------|-------|------|----------|
| CC9.1 | Subprocessors inventoried and reviewed | Ops / Counsel | Quarterly | [../legal/subprocessors.md](../legal/subprocessors.md) |
| CC9.2 | Vulnerability management: CI scans + optional ZAP + external pen | Eng | Continuous / annual | vuln policy; [../security-pentest.md](../security-pentest.md); `evidence/vuln-scans/`; `evidence/pentest/` |
| CC9.3 | Backup and restore capability with defined RPO/RTO | Ops | Daily backup / monthly drill | [../backup-restore.md](../backup-restore.md); BC policy |

---

## Availability (A1)

| ID | Control statement | Owner | Freq | Evidence |
|----|-------------------|-------|------|----------|
| A1.1 | Capacity and dependency health considered for production | Ops | Continuous | health/ready; [../performance.md](../performance.md); loadtest prep |
| A1.2 | Backups support recovery within documented RTO | Ops | Monthly drill | backup-restore; `evidence/backup-drills/` |

## Confidentiality (C1)

| ID | Control statement | Owner | Freq | Evidence |
|----|-------------------|-------|------|----------|
| C1.1 | Customer data classified and access restricted by tenant and role | Eng | Continuous | data-classification policy; RLS; RBAC |
| C1.2 | Sensitive settings encrypted at rest when encryption key configured | Eng | Continuous | Code: secrets_crypto |
| C1.3 | TLS in production; HSTS when ENVIRONMENT=production | Ops / Eng | Continuous | security headers middleware; pilot checklist |

---

## Evidence completeness

| Area | Type I design | Type II ops |
|------|---------------|-------------|
| Policies drafted | Yes (this pack) | Approvals in `evidence/policies-approvals/` |
| Pen test report | Placeholder | Attach PDF under `evidence/pentest/` |
| Access reviews / restore drills | Procedures ready | Fill folders with dated artifacts |
