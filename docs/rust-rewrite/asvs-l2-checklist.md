# OWASP ASVS Level 2 checklist (Rust crm-api / portal-api)

Status legend: Done / Partial / Todo

| ASVS area | Control | Status | Evidence |
|-----------|---------|--------|----------|
| V2 Auth | Password SHA-256+bcrypt-12 | Done | `lcm-auth` |
| V2 Auth | Password policy (len/upper/digit/special) | Done | `password_policy_ok` |
| V2 Auth | JWT HS256 + jti denylist | Done | Redis denylist |
| V2 Auth | Denylist fail-closed in production | Done | `is_jti_denied(..., fail_closed)` |
| V3 Session | HttpOnly cookies + Secure in prod | Done | cookie helpers |
| V4 Access | CSRF double-submit | Done | `CsrfLayer` |
| V4 Access | CSRF exempt list parity | Done | webhooks/OIDC/public/v1 |
| V4 Access | Rate limits (login + general) | Done | `RateLimitLayer` |
| V5 Validation | Body size limit 25MB | Done | `RequestBodyLimitLayer` |
| V7 Error | No stack traces to clients | Partial | JSON detail only |
| V8 Data | RLS SET LOCAL per write TX | Done | `apply_rls_session` on create |
| V9 Comm | TLS at edge; HSTS in prod | Done | nginx + headers layer |
| V10 Malicious | Security headers CSP/XFO | Done | `SecurityHeadersLayer` |
| V14 Config | Prod startup guards | Done | `assert_production_ready` |
| V14 Config | Docs disabled in production | Done | utoipa gated |
| V50 API | OpenAPI contract CI | Done | golden JSON + workflow |

Sign-off: staging ZAP baseline with no High/Critical before sole-Rust cutover.
