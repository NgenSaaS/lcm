# Pilot production posture checklist

Use this for **assisted design-partner** deploys scored as production-capable in
[`market-readiness-report.html`](market-readiness-report.html). Local Vite/Docker
dev defaults hide many of these controls — that is expected (**Local-off ≠ Gap**).

Companion onboarding steps: [`pilot-provisioning-checklist.md`](pilot-provisioning-checklist.md).  
**Five-tenant launch tracker:** [`launch-five-tenants.md`](launch-five-tenants.md).

Optional local rehearsal of production-style Host tenancy (built images, `ENVIRONMENT=production`, `ROOT_DOMAIN=lcm.local`): [`demo-verification-tenants.md` — Local prod-posture (Windows)](demo-verification-tenants.md#local-prod-posture-windows).

## Environment (required)

- [ ] `ENVIRONMENT=production` (or staging with production-like flags)
- [ ] `JWT_SECRET` ≥ 32 chars, not a known weak/default value
- [ ] `AUTH_ALLOW_EMAIL_ONLY=false` (startup rejects `true` in production)
- [ ] `CORS_ORIGINS` explicit allowlist (no `*`)
- [ ] `ROOT_DOMAIN` + wildcard DNS + TLS for `{slug}.{ROOT_DOMAIN}`
- [ ] Redis reachable (`REDIS_URL`); health check passes
- [ ] `AUTH_DENYLIST_FAIL_CLOSED=true` in production (recommended)

## Secrets / integrations

- [ ] Brevo configured (env or per-tenant Settings)
- [ ] Stripe keys set **only if** charging SaaS seats; then consider `BILLING_ENFORCE_SUBSCRIPTIONS=true` (see [`launch-five-tenants.md`](launch-five-tenants.md) flip order)
- [ ] Razorpay keys set when enabling freight invoice payment links (`RAZORPAY_*` in deploy `.env`)
- [ ] Optional: `SENTRY_DSN` for denylist/Redis outage alerts
- [ ] `BREVO_API_KEY` for demo-approve welcome emails
- [ ] `SANDBOX_DEFAULT_DAYS=14` (trial length for approved demos)
## Ops hygiene

- [ ] Rotate all `*@demo.com` / seeded passwords
- [ ] Confirm OpenAPI `/docs` is **off** (production middleware)
- [ ] Confirm HSTS applied (app when `ENVIRONMENT=production`, and/or nginx edge)
- [ ] `backup` service healthy, off-site copy configured, `backup drill` passed ([backup-restore.md](backup-restore.md))
- [ ] `monitor` service alerting (webhook / e-mail) and external heartbeat set — covers the API's Redis check via `/api/health/ready` ([pilot-runbook.md](pilot-runbook.md#2-backups-and-alerts-staging-then-production))

## Redis health smoke

```bash
# API readiness should include Redis when configured
curl -sS https://{host}/api/health/ready
# Or:
redis-cli -u "$REDIS_URL" PING   # expect PONG
```

## Sign-off

| Check | Owner | Date |
|-------|-------|------|
| Prod posture verified | | |
| Redis healthy | | |
| First tenant provisioned | | |
| No SOC 2 claims in customer materials | | |

## Related

- Trust FAQ: [`security-faq.md`](security-faq.md)
- Zapier / webhook samples: [`zapier-webhook-samples.json`](zapier-webhook-samples.json)
- SOC (deal-gated only): [`soc2-prep-checklist.md`](soc2-prep-checklist.md)
- Load & pen RoE: [`security-roe-load-pen.md`](security-roe-load-pen.md)
- Go / no-go gate: [`load-pen-go-no-go.md`](load-pen-go-no-go.md)
