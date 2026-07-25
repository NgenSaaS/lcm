# Support severity model

Applies to design-partner and early-access tenants.

## Channels

- Primary: designated shared inbox or ticket queue (set per environment)
- Urgent outage: on-call contact listed in the pilot agreement
- Do not use public GitHub issues for production incidents involving customer data

## Severity

| Level | Definition | Initial response target | Update cadence |
|-------|------------|---------------------------|----------------|
| **S1** | Full outage or cross-tenant data exposure risk | 1 hour (business) / 2 hours (off-hours if contracted) | Every 1 hour until mitigated |
| **S2** | Major feature down (login, quoting, import) for one tenant | 4 business hours | Daily |
| **S3** | Degraded performance or non-blocking defect | 1 business day | As needed |
| **S4** | Question / enhancement | Best effort | — |

## Ownership

| Role | Responsibility |
|------|----------------|
| Incident owner | Declares severity, coordinates fix, customer communication |
| Engineering | Investigation, patch, verification |
| Platform admin | Tenant suspend/activate, invite resend, billing status |

## Escalation

1. Acknowledge receipt and severity.
2. Capture `tenant_slug`, approximate time, request IDs from UI footer/build metadata, and screenshots.
3. Check `/api/health/ready`, Sentry, and API logs filtered by `tenant_id`.
4. If suspected isolation breach: suspend affected tenants if needed, preserve logs, escalate to S1.

## Maintenance

- Announce planned maintenance ≥48 hours ahead when possible.
- Prefer rolling deploys; avoid schema migrations without backup verification.
