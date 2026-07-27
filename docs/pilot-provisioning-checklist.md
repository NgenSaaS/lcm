# Pilot provisioning checklist

Use this for **assisted design-partner** onboarding (operator provisions via `/api/platform` or Platform UI).

## Pre-flight

- [ ] Staging/production stack healthy (`GET /api/health/ready`)
- [ ] `ROOT_DOMAIN`, wildcard DNS, and TLS validated
- [ ] `alembic upgrade head` applied (includes multitenancy + later migrations)
- [ ] Backup job configured ([backup-restore.md](backup-restore.md))
- [ ] Pilot agreement + privacy notice signed
- [ ] Support channel and severity owner assigned ([support-severity.md](support-severity.md))

## Provision

- [ ] Create tenant: slug, legal name, plan (`starter` / `growth` / trial)
- [ ] Invite or create first tenant admin (prefer activation link over plaintext password)
- [ ] Confirm admin can open `https://{slug}.{ROOT_DOMAIN}/login`
- [ ] Confirm `/api/auth/me` returns correct `tenantId` / `tenantSlug`
- [ ] Set branding (app name, logos) under Settings
- [ ] Configure Brevo sender (or confirm env fallback) and send a test email
- [ ] Import clients (and sample enquiries if agreed) via bulk import
- [ ] Walk enquiry → quote → public respond → invoice → shipment → portal login

## Isolation smoke (every new environment)

- [ ] Two tenants: same email addresses do not cross-read clients/quotations
- [ ] Suspended tenant returns 403
- [ ] JWT from tenant A rejected on tenant B host
- [ ] Optional seeded trio: [demo-verification-tenants.md](demo-verification-tenants.md) (`alpha` / `bravo` / `charlie`)

## Sign-off

| Item | Owner | Date |
|------|-------|------|
| Data import accepted | Customer | |
| Training completed | LCM | |
| Weekly value review scheduled | Both | |
| Pilot success metrics baseline recorded | Both | |

## Rollback

If cutover fails: restore DB from pre-provision backup; do not leave half-migrated tenants active.
