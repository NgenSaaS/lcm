# External penetration test — engagement package

Hand this package to a CREST (or equivalent) firm after [security-roe-load-pen.md](security-roe-load-pen.md) is signed.

## 1. Deliverables requested from the firm

| Deliverable | Required |
|-------------|----------|
| Executive summary (non-technical) | Yes |
| Technical findings with **CVSS** (or equivalent) | Yes |
| Reproduction steps / PoC (non-destructive) | Yes |
| Remediation guidance | Yes |
| Retest of Critical + High | Yes |
| Optional: letter of attestation after retest | Nice-to-have |

## 2. Scope summary

See [security-pentest.md](security-pentest.md). In short: multi-tenant freight CRM (React + Rust Axum + Postgres RLS + Redis), staging HTTPS only.

**Highest ROI attack classes:** cross-tenant IDOR, unsigned/forged webhooks, portal horizontal access, platform privilege escalation.

## 3. Architecture one-pager (attach)

- [security-overview.md](security-overview.md) — controls  
- [multitenancy.md](multitenancy.md) — subdomain tenancy + RLS  
- Stack: Vite SPA → nginx `/api` proxy → Rust Axum (`crm-api` / `portal-api`) → PgBouncer → Postgres; Redis for cache/denylist/rate limits; WeasyPrint sidecar for PDFs  

```mermaid
flowchart LR
  client[Browser_or_API] --> edge[TLS_nginx]
  edge --> api[Axum_crm_api]
  api --> pgb[PgBouncer]
  pgb --> pg[Postgres_RLS]
  api --> redis[Redis]
```

## 4. Access to provide (grey-box)

| Credential | Purpose |
|------------|---------|
| Staging base URL + tenant A/B hostnames | Target |
| Platform admin | `/api/platform` |
| Tenant A admin + sales | CRM |
| Tenant B admin | Isolation |
| Portal user (tenant A) | Portal |
| MFA staff account | Auth |
| `/api/v1` API key (tenant A) | Product API |
| Staging Stripe/Razorpay webhook secrets | Signature tests only |

**Do not** share production secrets or load-test-only service accounts used for k6 soak.

## 5. Window and contacts

| Field | Value |
|-------|-------|
| Test window (UTC) | |
| Blackout / freeze dates | |
| Emergency stop contact | |
| Eng rollback owner | |
| Slack / email bridge | |

## 6. Out of scope (repeat in contract)

Live customer production; other VPS tenants; physical / phishing of real users; destructive wipes; payment processor production infrastructure; sustained DoS beyond agreed stress.

## 7. Severity SLA (our side)

Critical ≤ 7 days · High ≤ 14 days · Medium ≤ 30 days · Low backlog. Retest Critical/High before go-live claims.

## 8. After engagement

1. Import findings into [security-pentest.md](security-pentest.md) table.  
2. Track remediations with PR/SHA.  
3. Retest → update [load-pen-go-no-go.md](load-pen-go-no-go.md).  
4. Do **not** claim SOC 2 ([soc2-prep-checklist.md](soc2-prep-checklist.md)).
