# Launch runbook — 5 assisted tenants

Companion to [`pilot-production-checklist.md`](pilot-production-checklist.md) and [`pilot-provisioning-checklist.md`](pilot-provisioning-checklist.md).

## Pre-flight (production)

- [ ] Wildcard DNS `*.{ROOT_DOMAIN}` + TLS
- [ ] Deploy env from [`.env.deploy.example`](../.env.deploy.example): Stripe, Razorpay, Brevo, `SANDBOX_DEFAULT_DAYS=14`
- [ ] `BILLING_ENFORCE_SUBSCRIPTIONS=false` until Stripe checkout smoke passes
- [ ] `GET /api/health/ready` green; backups scheduled
- [ ] Platform admin can open `/platform` and create tenants / approve demo requests

## Marketing funnel

1. Apex host `/` → redesigned landing (IBM Plex, blue/red).
2. `/request-demo` → multipart demo request (+ optional RFP/proposal).
3. Platform **Pending demo requests** → Approve → sandbox trial + credentials (+ Brevo email when `BREVO_API_KEY` set).
4. Customer signs in at `https://{slug}.{ROOT_DOMAIN}/login` — header **TrialTimer** shows remaining time; **Upgrade** uses Stripe checkout.

## Tenant tracker (fill for the 5)

| # | Company | Slug | Mode | Trial end | Stripe customer | Razorpay | CSM | Notes |
|---|---------|------|------|-----------|-----------------|----------|-----|-------|
| 1 | | | sandbox | | | off/on | | |
| 2 | | | sandbox | | | off/on | | |
| 3 | | | sandbox | | | off/on | | |
| 4 | | | sandbox | | | off/on | | |
| 5 | | | sandbox | | | off/on | | |

## Paywall flip order

1. Configure `STRIPE_*` + price IDs; test **Upgrade** on one internal sandbox tenant.
2. Confirm Razorpay invoice payment link on one pilot invoice.
3. Set `BILLING_ENFORCE_SUBSCRIPTIONS=true` on VPS and redeploy/restart `api`.
4. Expired trials receive **402** on staff APIs; Upgrade/Reactivate restores access.

## Razorpay smoke

1. Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` on deploy.
2. Create/send invoice payment link from CRM.
3. Complete test payment; confirm webhook updates invoice status.

## Do not claim

- SOC 2 attestation or CREST pen test in customer materials until evidence is filed.
