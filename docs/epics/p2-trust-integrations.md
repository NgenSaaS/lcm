# Epic P2 — Trust and integrations

**Status:** In progress / largely implemented in repo (Alembic `021_p2_p4`).  
**Horizon:** ~2–4 months after commercial MVP.

## Goals

Enterprise trust signals and programmable access without rewriting core CRM.

## Workstreams

### Identity
- [x] Fernet secrets crypto + Brevo encrypt-at-rest
- [x] `user_mfa_secrets` + TOTP enroll/confirm/disable + login MFA challenge
- [x] `user_sessions` list + revoke (jti denylist)
- [x] `tenant_identity_providers` + OIDC start/callback (`assert_feature("sso")`)
- [x] No support impersonation

### External API product
- [x] `/api/v1` clients/enquiries/quotations/shipments (API-key auth)
- [x] `api_keys` hashed secrets + scopes
- [x] `webhooks` + `webhook_deliveries` + Redis worker
- [x] [`docs/api-v1.md`](../api-v1.md)

### Privacy
- [x] `POST /api/settings/data-export` (+ download)
- [x] `POST /api/settings/data-delete` (schedule + legal_hold)
- [ ] Counsel-reviewed retention text (stub remains in legal/)

### Domains / email
- [x] `tenants.custom_domain` + verify + resolve after subdomain
- [x] [`docs/email-sender-trust.md`](../email-sender-trust.md)

### Assurance
- [x] [`docs/security-pentest.md`](../security-pentest.md)
- [x] [`docs/soc2-prep-checklist.md`](../soc2-prep-checklist.md) (deal-gated)

## Exit criteria
- [ ] MFA or OIDC used by ≥1 pilot tenant (ops)
- [ ] External integration with API key + webhook delivery proof (ops)
- [ ] Export/delete tested on non-prod tenant (ops)
- [ ] Pentest findings triaged (ops)
