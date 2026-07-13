# SOC 2 Type II Readiness Program

Logistics CRM is beginning a **SOC 2 Type II** readiness program aligned with AICPA Trust Services Criteria (Security required; Availability and Confidentiality recommended for SaaS CRM).

## Purpose

Enterprise freight forwarders and their auditors expect:

- Documented security policies and controls
- Evidence of control operation over time (Type II observation period, typically 6–12 months)
- A **Trust Center** or evidence pack for customer due diligence

This folder tracks control design, implementation status, and evidence collection — not a certification itself.

## Timeline (recommended)

| Phase | Duration | Activities |
|-------|----------|------------|
| **1. Gap assessment** | Weeks 1–4 | Map controls to codebase; policy drafts; risk register |
| **2. Remediation** | Weeks 5–12 | Close gaps (SSO, audit logs, backups, pen test) |
| **3. Type I** | Month 4–5 | Point-in-time control design attestation |
| **4. Type II observation** | Months 6–12 | Operate controls; collect continuous evidence |
| **5. Report** | Month 12+ | CPA firm issues SOC 2 Type II report |

## Implemented controls (v1.0+)

| Control area | Implementation |
|--------------|----------------|
| Authentication | JWT access (30 min) + refresh (7 d), bcrypt passwords, optional OAuth SSO |
| Session revocation | Redis jti blacklist; logout + refresh rotation |
| Authorization | 5-role RBAC; portal scoped by `client_id` |
| Audit trail | Append-only `audit_logs` table; admin query API |
| Rate limiting | Login + Brevo send (Redis) |
| Transport security | TLS at nginx; HSTS + CSP headers |
| Secrets | Env-based config; Brevo key masked in API |
| Change management | GitHub Actions CI (pytest, vitest, eslint, Playwright) |

## Documents in this folder

- [control-matrix.md](./control-matrix.md) — TSC mapping to CRM controls
- [evidence-checklist.md](./evidence-checklist.md) — artifacts to gather for auditors

## Next steps (owner: engineering + management)

1. Engage CPA firm / vCISO for readiness assessment
2. Publish internal policies: Access Control, Incident Response, Change Management, Backup & Recovery
3. Schedule annual penetration test and vulnerability scanning
4. Enable centralized logging (API audit + nginx access logs → SIEM)
5. Document backup/restore runbook for PostgreSQL
6. Create customer-facing Trust Center page (policies + SOC report request process)

## OAuth / SSO setup (enterprise)

Configure in production `.env`:

```bash
OAUTH_REDIRECT_BASE_URL=https://crm.yourdomain.com
OAUTH_FRONTEND_BASE_URL=https://crm.yourdomain.com
OAUTH_GOOGLE_ENABLED=true
OAUTH_GOOGLE_CLIENT_ID=...
OAUTH_GOOGLE_CLIENT_SECRET=...
# Or Azure AD:
OAUTH_AZURE_ENABLED=true
OAUTH_AZURE_TENANT_ID=your-tenant-id
OAUTH_AZURE_CLIENT_ID=...
OAUTH_AZURE_CLIENT_SECRET=...
```

Register redirect URIs at the identity provider:

- `https://crm.yourdomain.com/api/auth/oauth/google/callback`
- `https://crm.yourdomain.com/api/auth/oauth/azure/callback`

SSO applies to **existing staff accounts only** (matched by email). Provision users before first SSO login.
