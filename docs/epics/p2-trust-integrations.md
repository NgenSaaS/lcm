# Epic P2 — Trust and integrations

**Status:** Not started (demand- and deal-gated after P1 exit).  
**Horizon:** ~2–4 months after commercial MVP.

## Goals

Enterprise trust signals and programmable access without rewriting core CRM.

## Workstreams

### Identity
- Table `tenant_identity_providers` (OIDC issuer, client_id, secret encrypted with `SETTINGS_ENCRYPTION_KEY`)
- Login: OIDC authorization code → map email to `(tenant_id, email)` user
- MFA: TOTP for password users (`user_mfa_secrets`); session list + revoke endpoint
- No support impersonation until audited, consented, time-boxed design ships

### External API product
- Stable prefix `/api/v1/...` for clients, enquiries, quotations, shipments (thin wrappers over existing CRUD)
- `api_keys`: hashed secret, scopes, expiry, `last_used_at`
- `webhooks` + `webhook_deliveries`: URL, secret, events; Redis retry/backoff worker

### Privacy
- `POST /api/settings/data-export` → zip of tenant CRM JSON/CSV + uploads manifest
- `POST /api/settings/data-delete` → soft-delete schedule + hard purge job (legal hold flag)
- Document retention defaults in privacy policy (counsel)

### Domains / email
- `tenants.custom_domain` + DNS TXT verification; resolve after subdomain in tenant middleware
- Brevo: bounce/complaint stats if API allows; else SPF/DKIM checklist

### Assurance
- Schedule external pentest after API + billing land
- SOC2 prep checklist only if deals require it

## Conventions
- Every new table: `tenant_id` + RLS + app filter
- Tests: IDOR coverage in `test_multitenancy.py` style
- Prefer plan entitlements (`api_access`, `sso`) over env toggles

## Exit criteria
OIDC or MFA available for at least one pilot; API key auth for one integration; export path usable for offboarding.
