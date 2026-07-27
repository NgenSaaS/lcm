# Security FAQ (Trust Center draft)

Customer-facing diligence answers for assisted pilots. **Not** a SOC 2 attestation.

## How is data isolated?

Each workspace is a tenant (`{slug}.{ROOT_DOMAIN}`). Application queries and Postgres row-level security (RLS) scope CRM data to the active tenant. Platform operators use a separate control plane.

## How do sessions work?

Staff and portal users authenticate with httpOnly cookies (or Bearer JWT). Logout and refresh rotate tokens; revoked JTIs are stored in Redis. In production, denylist Redis failures fail closed (`AUTH_DENYLIST_FAIL_CLOSED` / production default).

## Do you support SSO?

Yes — OIDC (Google / Azure AD style) is in the product. Enable per tenant when an IdP is configured and the plan allows SSO. It is off until configured (Local-off ≠ missing).

## What about backups?

See [backup-restore.md](backup-restore.md). Nightly Postgres dumps are the baseline; restore drills should be logged monthly.

## Are you SOC 2 certified?

Not yet. A Type I **preparation** pack (policies, control matrix, evidence tree) is under [soc2/README.md](soc2/README.md); tracker: [soc2-prep-checklist.md](soc2-prep-checklist.md). Pen test reports attach later under `soc2/evidence/pentest/`. Do not display SOC badges until an independent attestation exists.

## Freight invoice payments vs SaaS billing

- **Stripe** on `/api/billing` = SaaS subscription for the tenant (optional; enforce via `BILLING_ENFORCE_SUBSCRIPTIONS`).
- **Razorpay** on `/api/invoices/.../payment-link` = collecting freight invoice amounts from the forwarder's customers.

## Contact

Route security questionnaires to your LCM operator / support severity owner ([support-severity.md](support-severity.md)).
