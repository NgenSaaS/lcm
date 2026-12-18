# Security overview

**Status:** Engineering controls description for pilots and diligence.  
**This document does not claim SOC 2, ISO 27001, GDPR certification, or any formal audit.**

SOC 2 Type I **preparation** documents (policies, control matrix, evidence tree) live under [`docs/soc2/`](soc2/README.md). Prep ≠ attestation.

Logistics CRM (LCM) implements defense-in-depth for a multi-tenant freight CRM. Controls below are evidenced in the application repository as of the market-readiness assessment.

## Authentication and sessions

- Passwords hashed with bcrypt after SHA-256 pre-hash (avoids bcrypt 72-byte truncation).
- Password strength policy (length, upper, digit, special).
- Access tokens carried in **httpOnly** cookies; refresh cookie for rotation; CSRF double-submit cookie + header for cookie sessions.
- JWT includes `jti`, `typ`, and tenant claims; Redis denylist on logout; tokens issued before `password_changed_at` are rejected.
- Portal accounts require password change before business APIs; optional rotation policy for portal users.
- `AUTH_ALLOW_EMAIL_ONLY` is rejected at startup when `ENVIRONMENT=production`.

## Tenant isolation

- Request tenant resolved from Host subdomain (`{slug}.{ROOT_DOMAIN}`) or, in development/test only, `X-Tenant-Slug`.
- Login scoped by `(tenant_id, email)`.
- Application queries filter by `tenant_id`; creates stamp tenant from context (never from untrusted body).
- Postgres **Row-Level Security** with `SET LOCAL app.tenant_id` on DB sessions.
- JWT `tenant_id` must match resolved workspace.

## Application security

- Role-based dependencies (staff, portal, admin, settings, platform admin).
- Rate limiting (login, general API, public quote respond, Brevo send) via SlowAPI + Redis when configured.
- Security headers: HSTS (prod), CSP, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy.
- HTML sanitization for template/email content.
- Production OpenAPI/docs endpoints disabled.
- Brevo send restricted; payload allowlist without arbitrary headers.
- Optional Fernet encryption for per-tenant secrets (`SETTINGS_ENCRYPTION_KEY`).

## Operations

- Structured request logging with optional anonymization; tenant id/slug on requests when resolved.
- Optional `SENTRY_DSN` for error monitoring (tags include tenant when available).
- CI: pytest, Vitest, ESLint, Playwright, Bandit, pip-audit, npm audit.
- Deploy compose requires explicit secrets (`JWT_SECRET`, `POSTGRES_PASSWORD`, etc.).

## Customer responsibilities

- Protect platform-admin credentials; use strong passwords / future SSO.
- Configure Brevo and DNS (SPF/DKIM) correctly.
- Keep `ROOT_DOMAIN` TLS and wildcard DNS current.
- Review subprocessors and legal docs under `docs/legal/` with counsel before production use.

## Reporting vulnerabilities

Email the project maintainers with reproduction steps. Do not file public issues with exploit details until a fix is available.
