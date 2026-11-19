# Transformation progress tracker

Source mandate: "Transform Existing Freight CRM into a Market-Ready, Premium Enterprise SaaS Product".
Baseline assessment: *Logistics CRM (NgenSaaS) — Codebase Analysis Report* (2026-11-16).

Status legend: ✅ verified (tests pass) · 🟡 in progress · ⏳ pending · ⛔ blocked (needs owner input/action)

## Phase 0 — Stop-ship security fixes

| ID | Item | Status | Evidence |
|----|------|--------|----------|
| C2 | Clients module scoped by `user.tenant_id`; `GET /api/clients/{id}` + post-update read-back tenant-filtered | ✅ | `tenant_isolation_tests::{list_clients_is_scoped_to_the_users_tenant, get_foreign_client_by_id_is_not_found}` — both **fail on the baseline code** and pass after the fix |
| C2 | Workspace mismatch (Host subdomain / `X-Tenant-Slug` ≠ user tenant) → 403 for every staff + portal endpoint | ✅ | `foreign_workspace_header_is_rejected_not_honoured` |
| C2 | Defence in depth: tenant-qualified joins to `clients`/`invoices`; `load_enquiry_for_quote` tenant-scoped; location overrides pinned to user tenant | ✅ | build + full suite green |
| C3 | Seed refuses published/weak passwords outside local dev; no passwords printed; deploy scripts/CI have no password defaults; seed output kept out of CI logs | ✅ | `seed_password_tests::*` |
| H1 | `.gitignore` covers `.env*`, `.tmp-*`, debug logs; root `.dockerignore` added | ✅ | — |
| H1 | Untrack `.env` (`git rm --cached .env`) and **rotate** Brevo key, JWT secret, DB/Redis passwords | ⛔ | Owner action — see "Owner actions" |
| H2 | Rate-limit / allowlist IP from trusted proxy hop (`TRUSTED_PROXY_HOPS`), not spoofable left-most XFF; limiter memory bounded | ✅ | `client_ip_tests::*` |
| H3 | Portal API: only `access` tokens, JTI denylist enforced (fail-closed in prod), tenant claim + workspace check | ✅ | build; covered by shared helper tests |
| H4 | `auth::require_user` and clients auth use the shared helper (denylist + workspace check); refresh validates denylist & user, binds `tenant_id`, **rotates** refresh token (old one revoked) | ✅ | `refresh_rotates_and_binds_tenant`, `refresh_tokens_cannot_call_the_api` |
| H5 | Inbound webhooks: routing table is the only trusted tenant source in production; payload `tenantSlug`/Host only in dev; unrouted messages are not stored under the default tenant; `tenantId` no longer echoed | ✅ | `routing_tests::production_trusts_only_the_routing_table` |
| H6 | Production startup logs an error when `SETTINGS_ENCRYPTION_KEY` is missing; `REQUIRE_SETTINGS_ENCRYPTION_KEY=true` makes it fatal | 🟡 | Hard-fail deferred until the key is provisioned (would otherwise break the next deploy) |
| M2 | Public quote-response token compared in constant time | ✅ | — |
| M3 | Enquiry-draft accept validates `clientId` belongs to the tenant | ✅ | — |

## Phase 1 — Production hardening (next)

| Item | Status |
|------|--------|
| C1: `lcm_app` role + fail-closed RLS on all 54 tenant tables + security-invoker views (migration `20261116000001_rls_enforce`) | ✅ | `lcm-db/tests/rls_enforced.rs` (4 tests; 2 fail on the old policies) |
| C1: tenant-transaction (`staff::tenant_tx`) used by clients, enquiries, quotations, invoices, shipments handlers | ✅ | full suite green with RLS enforced |
| C1: remaining modules (settings, reports, users, accounting, carrier intel, doc-extract reads, portal-api) onto `tenant_tx` | 🟡 next |
| C1: dedicated non-superuser login for app traffic — migrations provision `lcm_api` when `DB_APP_PASSWORD` is set (no superuser/DDL/`COPY PROGRAM`/role creation); compose switches with `DB_RUNTIME_USER`/`DB_RUNTIME_PASSWORD`; local production mode uses it by default | ✅ full suite (178 tests) passes connected as `lcm_api`; `COPY … TO PROGRAM` refused |
| One sign-in check everywhere. **Fixed:** billing and platform-admin routes accepted any signed token — refresh tokens, revoked (logged-out) tokens and the MFA-pending token, which let a platform admin skip the second factor. They now use the shared check (access tokens only, revocation list, user must exist) | ✅ `only_access_tokens_open_platform_and_billing` |
| Rate limits shared across API instances via Redis (fallback: in-process); per-account lockout after 10 failed sign-ins in 15 min (`LOGIN_LOCKOUT_*`), unknown e-mails treated the same, MFA codes counted too; `Retry-After` headers | ✅ `account_locks_after_repeated_failures_without_revealing_accounts` |
| Worker images built & published (`build-and-push-workers`); all 5 workers + upload volumes in `docker-compose.deploy.yml`; `worker-inbound` added to Dockerfile | ✅ (config) — first verified CD run pending |
| CI: runs on PRs; DB-backed tests can no longer silently skip (`LCM_REQUIRE_DB_TESTS=1`); migrate before unit tests | ✅ (config) |
| Web-app calls with no server route: probed all 174 calls against the running API. Phase 2a added e-mail templates CRUD (list was a stub), NPS, team invites + accept, send via Brevo, invoice share with PDFs, import rejected-rows file, platform tenant edit / platform access / data export, self-serve sign-up + verify (was a 501 stub) | ✅ 29 → 16 missing | `workspace_api_tests.rs` (5 DB tests, fake Brevo), unit tests, browser walkthrough (invite → accept → sign in; template persists) |
| Removed the unused `POST /api/integrations/notifications` web-app call (2026-11-17): **0** web-app calls without a server route | ✅ |
| Phase 2b: customs partner jobs (list/create/get/update/hand-off/settings + signed partner webhook), enquiry compliance (readiness, apply checklist to a customs job, compliance pack PDF), QuickBooks + Zoho Books connect/disconnect (tokens encrypted), GL CSV export, TallyPrime import pack (zip) | ✅ 16 → 1 missing (the unused `POST /api/integrations/notifications`) | `phase2b_api_tests.rs` (4 DB tests incl. tenant isolation, forged OAuth state, fake Intuit token server), unit tests (SSRF guard, state signing, CSV/XML escaping); probe re-run against the live API |
| **Security fix:** the Xero OAuth callback took the workspace id from an unsigned `state` → anyone could attach their own Xero org to another workspace. All three providers now use a signed, provider-bound, 10-minute, single-use state; connecting is admin-only | ✅ | forged-state test for Xero and QuickBooks |
| Customs hand-off URLs and partner endpoints go through an outbound guard (https only in production, no private/loopback/metadata addresses, pinned DNS, no redirects) | ✅ | unit tests |
| Not done: pushing invoices to QuickBooks / Zoho / Xero. The worker adapters are skeletons that return fake ids; needs sandbox developer accounts | ⏳ needs owner | owner action 10 |
| Fixed while doing this: plans table never seeded → every sandbox/self-serve/platform tenant creation failed (`20261116200001_seed_plans`); provisioning falls back to an existing plan | ✅ | migration up/down checked |
| Fixed: platform console admin list returned `{items}` but the page expects an array (list was always empty); tenant list now returns stored modules (editing a tenant used to switch every module back on) | ✅ | `platform_tenant_edit_export_and_access` |
| Fixed: Brevo API key now encrypted at rest; only a super admin may change Brevo settings (server matched the web app's rule); failed saves now return an error | ✅ | `brevo_backed_flows…` |
| Reports module reads under database-enforced workspace isolation; audit of remaining direct queries found none missing a workspace filter (all platform-wide by design or keyed to the signed-in user / a secret token) | ✅ `reports_count_only_own_workspace_under_rls` |
| `lcm-migrate` no longer prints database passwords | ✅ unit test |
| Error responses without internal details (M1): one middleware on crm-api and portal-api hides every 500 message and any driver/OS text in other errors, logs it with a request id returned to the client | ✅ unit + HTTP tests |
| Non-root containers: Rust services and the PDF service run as uid 10001; one-shot `volume-init` fixes ownership of existing upload volumes. nginx keeps its standard root master / unprivileged workers (moving to the unprivileged image would change the published ports) | ✅ compose validated; first image build pending on Docker |

## Phase 1b — Enquiry automation, CRM side (ADR-0003)

| Item | Status | Evidence |
|------|--------|----------|
| Remaining read/write handlers onto RLS tenant transactions (settings, audit, reports, users list, accounting settings/outbox, doc-extract, import jobs, drafts, location overrides, client update) | ✅ | `rls_wrapped_endpoints_still_serve_the_tenant` |
| Shared `lcm-enquiry` crate: one `create_enquiry` write path for UI, draft approval, auto-approval | ✅ | existing enquiry/doc-extract tests green |
| Migration `20261116000002_enquiry_automation`: branches, sales channels + history, client contact identifiers (backfilled), draft lifecycle/extraction/version, draft events, enquiry activities, policies, runs, notifications — all RLS-enforced | ✅ | up/down round-trip verified |
| Auto-approval rules + `worker-auto-approve` (strict `>` threshold, precedence, safeguards, oldest-first, advisory lock, SKIP LOCKED, savepoint batches, retries, dead-letter runs) | ✅ | `lcm-enquiry/tests/auto_approval.rs` (6) + unit tests (10) |
| Staff API: inbox buckets, draft detail/history, edit/approve/reject/clarify, policies, runs, channels (register, inbound-proof verification, activate/deactivate, history), client identifiers, branches, notifications | ✅ | `automation_api_tests` (4) |
| Signed internal API for lead-ingest (`/internal/v1/*`, HMAC) | ✅ | `automation_api_tests::internal_api_rejects_unsigned_and_tampered_requests`, `service_auth` tests |
| Legacy `/api/app/enquiry-drafts` delegate to shared approval; legacy statuses migrated | ✅ | — |
| lead-ingest microservice (ADR-0004): Brevo e-mail + Exotel WhatsApp/SMS adapters, webhook auth (token + optional IP allow-list), channel verification by inbound proof, identity via CRM (unknown senders never draft), Claude + OpenAI with fallback and schema-validated JSON, prompt-injection cap, grounding (no hallucinated values), duplicate + follow-up detection, transactional job queue with leases/backoff/DLQ, admin requeue, metrics, retention purge | ✅ | `lead-ingest` unit tests (23) + `crm-api::lead_ingest_e2e_tests` (2, real CRM over HTTP) + binary smoke run |
| Notification e-mail dispatcher for `notification_outbox` (Brevo; RLS per tenant; retry → failed) | ✅ | `lcm-enquiry/tests/notify_outbox.rs`, render escaping tests |
| nginx: only `/hooks/leads/{email,whatsapp,sms}` exposed; admin/metrics internal | ✅ | `nginx -t` both configs + routing check |
| Web app: Enquiry inbox (8 status views, team filter for managers, review form with per-field confidence, approve / save / needs-clarification / reject with optimistic locking), My channels (register + inbound-proof verification + history), Auto-approval policies (workspace / branch / member, branches, run log), client contacts card, notification bell | ✅ | `automationShared.test.js` (10) + Playwright walkthrough against live crm-api + lead-ingest (sales and admin, desktop and mobile) |
| lead-ingest: per-client lock so simultaneous copies of one enquiry produce one draft + one duplicate | ✅ | `simultaneous_copies_of_one_enquiry_create_one_draft` (fails without the lock, passes with it) |
| lead-ingest: migration URL never mixes service and generic DB settings | ✅ | `config::db_url_tests` |
| Removed leftover debug telemetry that sent session/login details to `127.0.0.1:7338` from every browser | ✅ | not present in `dist/` |
| Notification text uses readable field names ("transport mode", not `transportMode`) | ✅ | `label_tests` |

## Product decisions (owner, 2026-11-16)

- Demo tenants alpha/bravo/charlie stay on the live SaaS host for prospects (strong seeded passwords required).
- WhatsApp + SMS stay on **Exotel**.
- Lead extraction supports **both Claude and OpenAI** behind one provider abstraction.
- (2026-11-17) Visual identity **Harbour**: navy, classic gold, white only; square corners; Open Sans Light. Navy theme is the default, White theme available. Mockups in `ui-mockups/`.

## Design system — Harbour in the app (2026-11-17)

- [x] Harbour preset (Navy default + White), Open Sans default, settings migration v17.
- [x] Lean Harbour icons in the sidebar (shape data, no SVG files).
- [x] Palette clamp for legacy hard-coded colours under Harbour.
- [x] Server appearance defaults to Harbour; workspace appearance save works; personal choice kept (2026-11-17).
- [x] Visual audit: 30 screens + sign-in, theme menu, quick enquiry, both themes — palette-only, no low-contrast text.
- [x] Dashboard charts in API mode: `/api/analytics/dashboard` returns status counts, paid revenue and 6-month trend (2026-11-17).
- [x] Lanes, Desk and Manifest presets in the theme engine; verified on all screens in both modes (2026-11-17).
- [x] Font Awesome icons drawn from the Harbour set where an equivalent exists (35 names); 6 remain Font Awesome.
- [ ] Restyle the public landing and login pages to Harbour (with the marketing site).
- [x] Fonts bundled (three-colour themes + marketing); no Google Fonts on first load.

## UI/UX for non-technical users (2026-11-18)
- [x] UX-01 plain language · UX-02 required fields + error summary · UX-03 quick enquiry · UX-04 save bar + drafts · UX-05 My day · UX-06 KPI context · UX-07 accessibility (axe 0) · UX-08 labelled row actions · UX-09 survey banner.
- [ ] Next (P1, from the review): grouped menu (UX-10), quote from enquiry (UX-11), saved views (UX-12), team pipeline (UX-13), executive summary (UX-15), weekly digest (UX-16), marketing role and reports (UX-17–19, needs schema decision).
- [x] Undo after delete (`deleted_records`, 30 days) · monthly targets (UX-14, `sales_targets`) · pinned Settings save bar.

## Lead auto-capture — end-to-end tests and demo videos (2026-11-18)
- [x] `npm run test:e2e:lead-capture`: 9 recorded chapters (channels, contacts, e-mail / WhatsApp / SMS drafts, review and approve, missing details, duplicates, follow-ups, unknown senders, prompt injection, manager policies). Runbook: `e2e/specs/lead-capture/README.md`.
- [x] Fixed on the way: enquiry page crash (market-rates panel), duplicate drafts could not be rejected or approved (409), Approve blocked by dates written in words.
- [x] Server-side document numbers for enquiries, quotations and invoices (`document_numbering`, 2026-11-20).
- [ ] Show enquiry activities (client follow-ups) on the enquiry page.

## Phase 2+ — see roadmap in the analysis report

Enquiry-automation microservice · design system & app UI · marketing website · launch materials.

## Go-live readiness (2026-11-17)

- [x] Automatic nightly backups + off-site option + built-in restore drill (first drill PASS on development data) — `docs/backup-restore.md`
- [x] Monitoring and alerts (`monitor` service; webhook / e-mail / external heartbeat)
- [x] `scripts/staging-check.sh` and `docs/pilot-runbook.md`
- [ ] Staging test run (runbook §1) — after the owner pushes to staging
- [ ] Invoice push to QuickBooks / Zoho / Xero — needs sandbox credentials (owner action 10)
- [ ] Marketing site — needs product name and domain (owner)

## Owner actions required

0. ~~CI/deploy-doc changes~~ — **done** (16 Nov; worker-auto-approve + lead-ingest image builds added 17 Nov). Commit and push them with the rest of the changes before the next deploy.

1. **Rotate secrets** in your local `.env` / `.env1` (Brevo API key, `JWT_SECRET`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD`) and update the VPS `.env` + GitHub Environment secrets.
2. Stop tracking `.env`: `git rm --cached .env && git commit -m "Stop tracking .env"`.
3. Set **strong, unique** GitHub Environment secrets `DEMO_PORTAL_PASSWORD` and `DEMO_STAFF_PASSWORD` (12+ chars, upper, digit, symbol) on `saas`, `staging`, `production`. Deploys now fail fast without them.
4. Provision `SETTINGS_ENCRYPTION_KEY` (`openssl rand -base64 48`) in each environment, then set `REQUIRE_SETTINGS_ENCRYPTION_KEY=true`.
6. **lead-ingest** (see `adr/0004-lead-ingest-service.md`): set `LEAD_INGEST_WEBHOOK_TOKEN` (≥ 24 chars), `LEAD_INGEST_ADMIN_TOKEN`, `INTERNAL_API_SECRET` (same value as crm-api), `ANTHROPIC_API_KEY` and `OPENAI_API_KEY`; optionally `CLAMAV_ADDR`. Point the Brevo inbound webhook to `https://<host>/hooks/leads/email?token=…` and Exotel WhatsApp/SMS callbacks to `/hooks/leads/whatsapp` and `/hooks/leads/sms`.
7. Notification e-mails: set `BREVO_API_KEY`, `BREVO_SENDER_EMAIL` (a verified Brevo sender) and `APP_PUBLIC_URL` on `worker-auto-approve`.
8. **crm-api** (phase 2a): set `BREVO_API_KEY` / `BREVO_SENDER_EMAIL` on `api` too — used for invites when a workspace has no Brevo account and for self-serve sign-up e-mails (sign-up is refused in production without it; turn it off entirely with `SELF_SERVE_SIGNUP_ENABLED=false`). Set `SETTINGS_ENCRYPTION_KEY` before workspaces save Brevo keys, otherwise keys stay plaintext. Optional: `PLATFORM_MANAGEMENT_TENANT_ID` (enables granting platform-admin access to that workspace's admins), `PLATFORM_PRIMARY_ADMIN_ID` (default `u_platform_admin`), `TENANT_EXPORT_DIR` (default `/app/uploads/exports`, put it on a volume).
9. Run migrations on deploy (adds the three subscription plans if your database has none; existing plans are untouched).
10. **Accounting connect** (phase 2b): register developer apps and set `QBO_CLIENT_ID` / `QBO_CLIENT_SECRET` / `QBO_REDIRECT_URI` (…/api/integrations/accounting/oauth/quickbooks/callback) and `ZOHO_CLIENT_ID` / `ZOHO_CLIENT_SECRET` / `ZOHO_REDIRECT_URI` on `api`. Send sandbox credentials so the invoice push can be built and tested against the real APIs. Redis must be configured in production so OAuth states are single-use.
11. **Restricted DB login** (VPS `.env`): add `DB_APP_PASSWORD=<openssl rand -hex 24>`, `DB_RUNTIME_USER=lcm_api`, `DB_RUNTIME_PASSWORD=<same value>`, then deploy. The API's migration step creates the login before it connects; workers may restart once while it does. Roll back by removing the two `DB_RUNTIME_*` lines.
12. **Existing upload volumes**: the first deploy runs the `volume-init` one-shot (pulls `busybox:1.36`) to hand them to the new unprivileged user; nothing to do unless that pull is blocked.
13. **Backups and alerts** (`.env` on the VPS): `BACKUP_RCLONE_REMOTE` + `RCLONE_CONFIG_OFFSITE_*` for the off-site copy (an S3-compatible bucket with a 35-day lifecycle rule), `ALERT_WEBHOOK_URL` and/or `ALERT_EMAIL_TO`, and `ALERT_HEARTBEAT_URL` from an external check (e.g. healthchecks.io). See `docs/backup-restore.md`.
5. Set `INBOUND_WEBHOOK_TOKEN` and add `tenant_inbound_routes` rows for every Exotel DID / Brevo inbox — in production unrouted messages are now dropped instead of landing in the default tenant.
