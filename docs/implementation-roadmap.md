# Implementation roadmap (living checklist)

Synced to the market-readiness implementation plan. Source analysis: [market-readiness-report.md](market-readiness-report.md).

## Status legend

- [ ] Not started
- [~] In progress
- [x] Done in repo

## P0 — Pilot gates

- [x] Rewrite README (accurate stack/auth/tenancy)
- [x] Security overview, pilot checklist, support severity, backup-restore
- [x] Legal stubs under `docs/legal/`
- [x] AuditEvent model + service hooks
- [x] Platform tenant usage counters
- [x] `/api/health/ready` + version metadata
- [x] Sentry tenant tags (when `SENTRY_DSN` set)
- [x] Build metadata env (`GIT_SHA` / `VITE_APP_VERSION`)
- [ ] Staging cutover evidence recorded (ops — fill after real staging run)

### Staging cutover evidence

| Check | Pass? | Date | Notes |
|-------|-------|------|-------|
| `alembic upgrade head` | | | |
| Wildcard DNS/TLS | | | |
| Two-tenant IDOR | | | |
| Suspended tenant 403 | | | |
| JWT mismatch 401 | | | |
| Restore drill | | | |

## P1 — Commercial SaaS MVP

- [x] Plans / subscriptions / usage tables
- [x] Stripe checkout + webhooks (assisted)
- [x] Entitlement guards (seats / features)
- [x] Invite activation tokens
- [x] Onboarding checklist API + banner
- [x] Audit log API + Settings UI
- [x] Platform billing/usage display

## P2 — Trust & integrations (epic)

See [epics/p2-trust-integrations.md](epics/p2-trust-integrations.md).

## P3 — Competitive depth (epic)

See [epics/p3-competitive-depth.md](epics/p3-competitive-depth.md).

## P4 — Growth ops (epic)

See [epics/p4-growth-ops.md](epics/p4-growth-ops.md).
