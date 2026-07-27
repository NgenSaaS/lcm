# System description — Logistics CRM (LCM)

**Document type:** SOC 2 Type I system description (draft)  
**As-of date:** 27 July 2026  
**Approval:** Name ________ Date ________ (counsel / management)

## 1. Overview

Logistics CRM (LCM) is a multi-tenant cloud application that helps small and regional freight forwarders manage the commercial lifecycle: clients, enquiries, pricing collaboration, quotations, invoices, shipments, documents, email, and a branded client portal. A platform control plane provisions and suspends tenants and toggles modules.

LCM is **not** a TMS, WMS, customs system, or statutory ERP.

## 2. System boundary

### In scope

| Layer | Components |
|-------|------------|
| Clients | React SPA (Vite); staff UI and client portal |
| Edge | TLS termination (nginx / reverse proxy); CORS allowlist |
| Application | FastAPI API (`/api/*`); background bulk-import worker; optional WeasyPrint PDF sidecar |
| Data | PostgreSQL 16 with **Row-Level Security** (`app.tenant_id`); Redis (cache, JWT denylist, rate limits, webhook queue) |
| Identity | Email/password; optional MFA (TOTP); optional OIDC SSO; httpOnly cookie JWT + CSRF; Bearer for API/tests |
| Integrations (when configured) | Brevo (email); Stripe (SaaS seat billing); Razorpay (freight invoice payment links); outbound HMAC webhooks; `/api/v1` API keys; FedEx/DHL tracking; Twilio/Meta WhatsApp outbox |
| Ops | Docker Compose / VPS deploy; GitHub Actions CI (tests, Bandit, pip-audit, npm audit); optional Sentry |

### Out of scope

- End-user browsers and customer corporate networks
- Payment processor core infrastructure (Stripe / Razorpay production platforms)
- Email delivery backbone beyond Brevo contractual boundary
- Local developer machines and personal test databases without customer data

## 3. Infrastructure

Typical production posture: VPS or VM running Docker Compose (`docker-compose.prod.yml` / deploy compose) with Postgres, PgBouncer, Redis, API (multiple Uvicorn workers), web (nginx), WeasyPrint, and bulk-import worker. Secrets via environment / secret manager — not committed to git.

See [../pilot-production-checklist.md](../pilot-production-checklist.md) and [../deployment-docker-hub-vps.md](../deployment-docker-hub-vps.md).

## 4. User classes

| Class | Access |
|-------|--------|
| Platform operator | Cross-tenant provision, suspend, modules (`/api/platform`) |
| Tenant admin / staff (Admin, Sales, Pricing, Boss) | Tenant-scoped CRM per RBAC |
| Client portal user | Own client’s enquiries, quotes, invoices, shipments; optional pay-invoice |
| Machine clients | `/api/v1` API keys; inbound webhooks (Stripe, Razorpay, Brevo) with signature checks |

## 5. Data categories

| Category | Examples | Handling notes |
|----------|----------|----------------|
| Tenant business data | Clients, enquiries, quotes, invoices, shipments | Isolated by `tenant_id` + RLS |
| Authentication | Emails, password hashes, MFA secrets, sessions | Hashed passwords; secrets encrypted at rest when stored as tenant settings |
| Billing | Stripe customer/subscription refs | SaaS billing only — distinct from freight Razorpay intents |
| Operational | Audit events, import uploads, webhook deliveries | Retained per data-classification policy |
| Telemetry | Structured request logs; optional Sentry | Anonymization options in config |

## 6. Trust boundaries (multi-tenancy)

- Tenant resolved from Host subdomain `{slug}.{ROOT_DOMAIN}` (production).
- JWT carries `tenant_id`; mismatch with resolved tenant is rejected.
- Application queries filter by tenant; Postgres RLS enforces `tenant_id = current_setting('app.tenant_id')`.
- Platform operators use a protected control plane, not arbitrary cross-tenant CRM access.

Details: [../multitenancy.md](../multitenancy.md), [../security-overview.md](../security-overview.md).

## 7. Subprocessors

Current inventory: [../legal/subprocessors.md](../legal/subprocessors.md). Material changes notified per DPA.

## 8. Complementary user-entity controls

Customers are responsible for: strong platform/tenant admin credentials; configuring their IdP if using OIDC; Brevo/DNS (SPF/DKIM); reviewing legal docs with counsel; not sharing portal credentials.

## 9. Significant changes

Record material architecture changes in change tickets ([evidence/change-tickets/](evidence/change-tickets/)) and update this description before Type I examination.
