# Rules of engagement — load testing and penetration testing

**Product:** Logistics CRM (LCM)  
**Applies to:** Staging / production-*posture* environments only  
**Does not apply to:** Live customer production tenants or third-party payment infrastructure  

Companion docs: [pilot-production-checklist.md](pilot-production-checklist.md), [security-pentest.md](security-pentest.md), [../loadtest/README.md](../loadtest/README.md).

---

## 1. Purpose

Authorize controlled **load** (capacity / SLO) and **penetration** (security) testing against agreed hosts so findings are actionable without harming customers or shared infrastructure.

## 2. In-scope targets

Fill before each engagement:

| Item | Value |
|------|--------|
| Primary base URL (HTTPS) | `https://________` |
| Tenant slug A (load + grey-box) | |
| Tenant slug B (isolation / IDOR) | |
| API base | `{base}/api` |
| Platform host (if separate) | |
| Test window (UTC) | |
| Emergency contact / rollback owner | |
| Git commit / image tags under test | |

**Allowed activities**

- Authenticated and unauthenticated HTTP(S) against in-scope hosts
- k6 / existing Python load scripts with agreed VU ceilings
- Grey-box use of provided credentials (staff, portal, platform, API key)
- OWASP ZAP baseline / nuclei against staging
- Invalid webhook signature probes (staging secrets only)
- Accounting OAuth callbacks (Intuit/Zoho) and books APIs **on staging sandboxes only** — never against customer production QBO/Zoho/Tally companies unless explicitly listed in the in-scope table

## 3. Out of scope (unless written approval)

- Live customer production data or production customer tenant hostnames
- Other customers or unrelated services on the same VPS / VPC
- Physical access, phishing of real customers/employees, social engineering without a separate RoE
- Destructive DB wipes, ransomware simulation, disk/firmware attacks
- Payment processor live systems (Stripe/Razorpay production); use staging keys / mocks only
- Customer production QuickBooks / Zoho / Tally companies (use Intuit/Zoho sandboxes and local Tally test companies)
- Sustained DoS that risks shared hosting neighbors beyond agreed stress tests
- Attempts to pivot into CI secrets, Docker Hub, or cloud consoles outside the staging project

## 4. Environment posture lock (required before testing)

Confirm against [pilot-production-checklist.md](pilot-production-checklist.md):

| Control | Required |
|---------|----------|
| `ENVIRONMENT=production` (or staging host with production-like flags) | OpenAPI `/docs`, `/redoc`, `/openapi.json` **off** |
| Redis healthy (`/api/health/ready`) | Rate limits + JWT denylist |
| `AUTH_ALLOW_EMAIL_ONLY=false` | Password / MFA paths exercised |
| `RATE_LIMIT_ENABLED=true` | Realistic throttling (raise only for dedicated soak IPs if agreed) |
| TLS + CORS allowlist | No `*` |
| PgBouncer + documented `UVICORN_WORKERS` | Matches [performance.md](performance.md) |
| Postgres / Redis **not** publicly reachable | Infra smoke |
| Demo passwords rotated; dedicated load vs pen accounts | No shared “attacker” + load user |

### Accounts to provision (minimum)

| Role | Count | Notes |
|------|-------|-------|
| Platform admin | 1 | `/api/platform` |
| Tenant A admin + sales | 1 each | Load suite login |
| Tenant B admin | 1 | Cross-tenant IDOR |
| Portal client (A) | 1 | Portal horizontal tests |
| MFA-enabled staff | 1 | Pen only |
| `/api/v1` API key | 1 | Scoped to tenant A |
| Load-test service user | 1 | **Not** shared with external pen testers |

Provision tenants via `/api/platform` per [pilot-provisioning-checklist.md](pilot-provisioning-checklist.md).

## 5. Load-test constraints

| Parameter | Default ceiling | Notes |
|-----------|-----------------|-------|
| Peak VU | 150 | Spike may briefly hit 200 |
| Soak duration | 2–4 h | Overnight only with monitoring |
| Stress | One controlled run | Stop if host/neighbor impact |
| PDF / WeasyPrint | Cap concurrent PDF VUs | Avoid starving CRM lists |
| Payment links | Create only; no live capture | Skip or mock Razorpay |

Stop load immediately if: sustained 5xx cascade, disk full, Redis/Postgres OOM, or host provider abuse alerts.

## 6. Pen-test constraints

- Methodology: OWASP WSTG + ASVS L2 aligned; PTES-style reporting
- Prefer **grey-box** with credentials above; black-box reconnaissance allowed on in-scope URLs
- Log findings in [security-pentest.md](security-pentest.md); CVSS where possible
- **Severity SLA:** Critical ≤ 7 days; High ≤ 14 days; Medium ≤ 30 days; Low/Info backlog
- Retest Critical/High before any marketing “security tested” language
- Do **not** claim SOC 2 from pen alone ([soc2-prep-checklist.md](soc2-prep-checklist.md))

## 7. Data handling

- Use synthetic / demo data only
- Pen artifacts (Burp exports, screenshots) stored encrypted; retain ≤ 90 days unless legal hold
- No customer PII copies off-platform without DPA review

## 8. Communication and stop conditions

| Event | Action |
|-------|--------|
| Suspected data exposure beyond test tenants | Stop; notify emergency contact |
| Accidental hit on production hostname | Stop; notify; preserve evidence |
| Provider / abuse complaint | Stop load; document |
| Critical finding exploitable remotely | Notify same day; patch priority |

## 9. Sign-off

| Role | Name | Date | Signature / ack |
|------|------|------|-----------------|
| Product / eng owner | | | |
| Staging operator | | | |
| Load executor | | | |
| Pen lead (internal or firm) | | | |

---

## Related

- Load suite: [../loadtest/README.md](../loadtest/README.md)
- Campaign runbook: [load-test-campaign-runbook.md](load-test-campaign-runbook.md)
- Report template: [load-test-report-TEMPLATE.md](load-test-report-TEMPLATE.md)
- External package: [security-pen-engagement-package.md](security-pen-engagement-package.md)
- Go / no-go: [load-pen-go-no-go.md](load-pen-go-no-go.md)
