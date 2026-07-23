# Logistics CRM Market Readiness Report

Analysis date: 2026-07-14

## Executive Verdict

Logistics CRM is market-ready for controlled SMB freight-forwarder pilots and early paid deployments where the buyer accepts VPS/on-prem Docker hosting and a focused CRM scope. It is not yet enterprise-SaaS ready and should not be positioned as a full TMS, customs, accounting, or carrier-network platform.

Recommended market readiness score: 72/100.

| Area | Score | Readiness |
| --- | ---: | --- |
| Core product workflow | 85 | Strong |
| Customer-facing portal | 78 | Good |
| Security baseline | 72 | Pilot-ready, needs broader audit coverage |
| Deployment and operations | 70 | Solid Docker/VPS path, build verification needs attention |
| Test and release discipline | 64 | Meaningful coverage, local verification blocked here |
| Integrations | 45 | Email/PDF live; payments/accounting/carrier APIs absent |
| AI and automation | 30 | Rule-based workflow only; no LLM/OCR intelligence |
| Enterprise/compliance | 38 | SOC 2 readiness docs exist; certification and controls not complete |

## Product Positioning

Best-fit initial market:

- Freight forwarders with 5-50 staff in India/Southeast Asia.
- Teams that currently manage enquiries, quotations, invoices, and client updates through spreadsheets, email, and manual status follow-up.
- Buyers comfortable with self-hosted or vendor-managed VPS deployments.

Avoid positioning as:

- A full transport management system.
- A customs filing platform.
- An accounting system.
- A multi-tenant enterprise SaaS platform.
- An AI freight automation product.

The strongest pitch today is: a modern freight CRM that digitizes the sales-to-shipment communication workflow quickly, with client portal visibility, branded documents, role-based internal workflows, and Docker deployment.

## What Is Already Strong

### End-to-End Freight CRM Coverage

The app covers the main commercial freight-forwarding workflow:

- Clients
- Enquiries
- Pricing assignment
- Quotations
- Public quote accept/reject links
- Invoices
- Invoice and bill-of-lading document generation
- Shipments
- Reports
- Client portal
- Email templates and Brevo sending
- Bulk import

Evidence:

- Frontend routes are wired in `src/App.jsx` for dashboard, clients, enquiries, quotations, invoices, shipments, reports, users, email templates, settings, help, bulk import, and portal pages.
- Backend routers are included in `backend/app/api/__init__.py` for all major modules.
- README describes a coherent v1 product surface and deployment story.

### Customer Portal Exists

The portal is a meaningful market-readiness advantage. It supports read-only client access for:

- Enquiries
- Quotations
- Invoices
- Invoice/BL downloads
- Shipments
- Portal reports

Evidence:

- `backend/app/api/portal_crm.py`
- `backend/app/api/portal_shipments.py`
- Portal frontend routes in `src/App.jsx`
- Portal password-change gate and initial password flow.

### Security Baseline Is Better Than The Older Draft Suggested

The prior HTML draft in `docs/market-readiness-report -v0.html` is stale. Several items it called missing are now implemented.

Implemented now:

- JWT access and refresh tokens.
- Token revocation on logout/refresh.
- Redis-backed rate limits for login and Brevo send.
- Bcrypt password hashing with SHA-256 pre-digest.
- Random 16-character initial portal passwords.
- Portal users forced to change initial passwords.
- Masked Brevo API key reads.
- API security headers middleware.
- OpenAPI docs can be disabled by config.
- Google/Azure OAuth hooks exist behind configuration.
- Audit log query API exists.

Evidence:

- `backend/app/api/auth.py`
- `backend/app/security.py`
- `backend/app/rate_limit.py`
- `backend/app/services/portal_credentials.py`
- `backend/app/crud/settings.py`
- `backend/app/middleware/security_headers.py`
- `backend/app/api/audit_logs.py`

### Production Deployment Story Is Real

The repo includes a practical deployment path:

- Docker Compose files for dev/prod/deploy.
- Nginx config.
- PgBouncer assets.
- WeasyPrint sidecar.
- VPS deployment docs.
- GitHub Actions CI/CD for backend tests, frontend tests, lint, Playwright, Docker image build/push, and staging/production deploy.

Evidence:

- `.github/workflows/*.yml`
- `docker-compose.prod.yml`
- `docker-compose.deploy.yml`
- `Dockerfile.web`
- `backend/Dockerfile`
- `docker/weasyprint_service/*`
- `docs/deployment-docker-hub-vps.md`

### Test Inventory Is Meaningful

Current test inventory:

- 35 backend test modules.
- 11 frontend test files.
- 5 Playwright E2E specs.
- CI runs pytest, Vitest, ESLint, and Playwright before Docker publish/deploy.

This is enough to support pilots, especially compared with many early vertical SaaS products. It is not yet enough to claim enterprise-grade release assurance.

## Market Readiness Gaps

### P0: Prove Production Build Reliability

Local `npm.cmd run build` transformed 1,875 modules but failed during HTML asset emission:

`The "fileName" or "name" properties of emitted chunks and assets must be strings that are neither absolute nor relative paths, received "D:/logistics-crm/index.html".`

This may be caused by the Codex Windows sandbox path mapping and Vite 8/Rolldown interaction, because `vite.config.js` is simple and does not intentionally emit an absolute HTML file. Still, a production web image depends on `npm run build`, so this must be treated as a release blocker until verified on CI or a clean local machine.

Recommended action:

- Run CI on the target branch and confirm `build-and-push` succeeds.
- If failure reproduces, pin Vite to a known stable version or adjust config for Vite 8/Rolldown Windows behavior.
- Add an explicit local/CI smoke check for the built Docker web image.

### P0: Replace Seeded Demo Passwords Before Any Customer Deployment

README states seeded staff accounts use password `demo` after first deploy. That is acceptable for bootstrap only if deployment steps force rotation.

Recommended action:

- Add a first-run production checklist screen or CLI warning.
- Add an admin password rotation command.
- Consider disabling seeded users by default in production, or require explicit `SEED_DEMO_USERS=true`.

### P1: Audit Coverage Is Incomplete

Audit logging exists, but code search shows `record_audit()` is currently concentrated in auth and client flows. Core financial/workflow entities such as enquiries, quotations, invoices, shipments, users, settings, and templates need consistent create/update/delete/share audit events.

Recommended action:

- Add audit events for every money-bearing or customer-visible action.
- Include before/after summary for critical fields.
- Add tests proving audit events are emitted for quotation acceptance, invoice updates, shipment status changes, user changes, settings changes, and email sends.

### P1: Integrations Are Too Thin For Broader Market Competition

Live integrations:

- Brevo transactional email.
- WeasyPrint PDF generation.
- OpenStreetMap/Leaflet for map display.
- Public quote response links.

Missing peer-standard integrations:

- Razorpay/Stripe payment links.
- QuickBooks/Xero/Tally export or sync.
- Carrier tracking APIs.
- WhatsApp/SMS notifications.
- Generic inbound/outbound webhooks.
- Zapier/Make connector.

Recommended action:

- For India/SEA pilots, prioritize Razorpay payment links and WhatsApp notifications.
- For accounting-minded buyers, add Tally export first, then QuickBooks/Xero.
- For operational visibility, start with manual tracking plus customer notifications before taking on full carrier APIs.

### P1: Client Portal Is Read-Only

Read-only portal is enough for visibility. It is weaker for self-service adoption.

Recommended next portal features:

- Client-created enquiry/RFQ.
- Invoice payment action.
- Document upload/request flow.
- Shipment comment thread.
- Notification preferences.

### P1: Multi-Tenant SaaS Foundation Is Missing

The current architecture appears oriented to a single company deployment rather than shared multi-tenant SaaS. That is fine for VPS/on-prem sales, but it limits scalable SaaS packaging.

Recommended action:

- Decide explicitly between self-hosted vertical product and multi-tenant SaaS.
- If SaaS is the goal, introduce tenant/org boundaries before growth makes this expensive.
- Add tenant-scoped tests across every list/detail endpoint.

### P2: AI Claims Should Be Avoided For Now

The quick enquiry bot is a rule-based wizard, not AI. There is no visible LLM, OCR, embedding, document extraction, RFQ parsing, or predictive model layer.

Recommended AI roadmap:

1. Document extraction MVP for BL/AWB/commercial invoice into draft enquiry/invoice fields.
2. RFQ email/WhatsApp parsing into draft enquiries.
3. Pricing/margin suggestions based on historical lanes and win/loss.
4. Client portal assistant strictly scoped to that client's records.

Until then, marketing should say "guided quick enquiry" rather than "AI assistant."

### P2: Compliance Is Readiness, Not Certification

SOC 2 readiness docs exist, which is a good sign. But market-facing enterprise claims require more:

- Completed control ownership.
- Evidence collection.
- Penetration test.
- Vendor risk process.
- Incident response process.
- Backup/restore evidence.
- Access reviews.
- Trust-center style collateral.
- Independent audit/certification if selling to enterprise.

## Verification Results From This Environment

Commands attempted:

- `npm run test`: blocked by PowerShell execution policy for `npm.ps1`; rerun as `npm.cmd run test`.
- `npm.cmd run test`: failed in the Codex sandbox because Vitest resolved test paths through `C:/Users/CodexSandboxOffline/.codex/.sandbox/...` and could not load files that exist under `D:/logistics-crm`.
- `npm.cmd run lint`: failed because ESLint attempted to scan sandboxed `backend/.pytest_cache` and hit `EPERM`.
- `npm.cmd run build`: transformed modules but failed at Vite HTML asset emission with an absolute Windows path.
- `python -m pytest`: failed because local Python 3.13 does not have pytest installed.

Interpretation:

- Frontend test/lint failures are likely contaminated by sandbox path/permission behavior.
- Backend tests could not be run because the local Python environment lacks dev dependencies.
- The build failure needs independent confirmation because it affects the production Docker image path.
- CI configuration is present and should be treated as the source of truth once run on GitHub.

## Go-To-Market Recommendation

### Launch Now, But As Pilot-Ready

Launch with 2-5 design partners or controlled paid pilots.

Ideal pilot promise:

- "We will replace spreadsheet/email tracking for enquiries, quotes, invoices, and customer visibility within 2-4 weeks."

Do not promise:

- Enterprise compliance.
- Deep carrier automation.
- AI document automation.
- Full accounting replacement.
- Multi-branch SaaS tenant isolation.

### 30-Day Readiness Plan

1. Confirm production build and Docker image creation on CI.
2. Remove or harden seeded demo credentials for production.
3. Add audit logging for quotations, invoices, shipments, users, settings, and email sends.
4. Run a clean staging deployment from `docker-compose.deploy.yml`.
5. Create a deployment acceptance checklist: login, create client, create enquiry, price, quote, accept public link, invoice, PDF download, email send, portal login, shipment update, report export.

### 60-Day Commercial Plan

1. Add Razorpay payment links for invoices.
2. Add WhatsApp/SMS notification support.
3. Add Tally/QuickBooks export path.
4. Add portal RFQ creation.
5. Create buyer-facing onboarding docs and role-specific training scripts.

### 90-Day Differentiation Plan

1. Add AI/OCR document extraction MVP with human review.
2. Add outbound webhooks.
3. Add stronger observability: structured logs, health dashboards, backup/restore checks.
4. Begin SOC 2 evidence collection if enterprise customers are a target.

## Bottom Line

This is not a prototype. It has a real product surface, real backend architecture, real deployment assets, and meaningful tests. The core CRM is strong enough for SMB pilots.

The main market risk is not feature completeness inside the CRM pipeline; it is operational confidence and competitive expectations around integrations, audit/compliance, payments/accounting, and automation. Resolve the production build uncertainty, harden first-run security, broaden audit coverage, and package deployment/onboarding tightly. After that, the product is credible for early commercial use.


