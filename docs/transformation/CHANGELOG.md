# Changelog — enterprise transformation

## [Unreleased] — TallyPrime Windows agent, phase 1 (2026-11-22)

Paid add-on module `tally_agent` (off until the platform turns it on for a workspace).

### Added
- **Windows agent** (`backend-rs/crates/tally-agent`): runs as the Windows service `NgenSaaSTallyAgent` (automatic, delayed start, restarts on failure). Its setup page opens on `127.0.0.1:47321` from the Start menu: pair with the workspace, check TallyPrime, turn sync on. It long-polls the workspace for invoice jobs and posts each voucher to TallyPrime's XML port. A journal of posted jobs stops a voucher being posted twice when an answer is lost.
- **Installer** (`installer/TallyAgent.wxs`, WiX 5): per-machine MSI; Start-menu shortcut; data folder locked to SYSTEM and Administrators. Uninstalling (not upgrading) runs `tally-agent unpair`.
- **Only inside the SaaS:** the installer is never a public file. CI copies it to the VPS, and the API serves it only to a signed-in admin or boss of a workspace with the add-on (`GET /api/integrations/tally-agent/download`).
- **No reuse after uninstall:** pairing needs a one-time code (24 h) made by a signed-in admin. Uninstalling revokes the PC and deletes its credential. The credential is DPAPI-sealed to the machine, stored only as a hash in the CRM, and accepted only on its own workspace's address. A reinstall needs a new code.
- **CRM:** Settings → Accounting connection gets provider "TallyPrime (Windows agent)" (defaults to "Only when I press Send") and a Tally agent panel. The panel covers download, pairing code, paired PCs (pause, revoke), Tally companies with ledger mapping (ledgers read from Tally), the queue, and failed invoices with Retry. Invoices get a **Send to accounting** button, with a company picker when there are several Tally companies.
- **API:** `/api/integrations/tally-agent/*` (admin) and `/api/agent/v1/*` (pair, unpair, heartbeat, tally-ledgers, jobs, result).
- **Voucher XML** (`crates/lcm-tally`): CGST and SGST inside the company's state (or for unregistered customers), IGST across states; optional round-off; stable `REMOTEID`; customer ledger created or updated first. Replies are parsed in UTF-8 or UTF-16.
- Migration `20261122000001_tally_agent`: tables `accounting_agents`, `accounting_agent_pairing_codes` and `accounting_tally_companies` (RLS). Nullable `leased_until` and `leased_by` columns added to `accounting_sync_outbox`.

### Changed
- `worker-accounting` skips provider `tally_agent`; those jobs wait for the agent.
- `POST /api/integrations/accounting/sync/invoices/{id}` accepts an optional `?tallyCompanyId=`.
- CI: `tally-agent-windows` builds, tests and packages on Windows. It signs when `WINDOWS_CODESIGN_PFX_BASE64` and `WINDOWS_CODESIGN_PASSWORD` are set on the `saas` environment, otherwise it publishes an unsigned preview. `publish-tally-agent` copies the installer to the VPS. The api container mounts `./tally-agent` read-only.

### Not yet (planned)
- Self-update, a test voucher from the setup page, and credit notes and receipts.
- A run against a licensed TallyPrime (phase 0 gate): tested here against a TallyPrime stand-in only.

## [Unreleased] — Sidebar grouped by workflow; Harbour sidebar matches the mockup (2026-11-22)

### Changed
- **Sidebar grouping (all roles, by privilege).** The flat "Main menu" list is now: Dashboard · **Sales** (Enquiry inbox, Enquiries, Clients, Quotations, Invoices) · **Lead capture** (My channels, Auto-approval, Upload documents) · **Insights** (Reports, Targets) · **Operations** (Shipments, Customs, Compliance) · **Admin** (Users, Email templates, Accounting connection, Data import, Recently deleted, Audit logs, Security, Settings) · **Account** (Help, Logout). Each item keeps its existing role, privilege and module checks; a group appears only when the user can see at least one of its items. Platform admins keep a **Platform** group at the top.
- **Admin group** is collapsible, remembers its state per browser, opens automatically on an admin page, and opens for the app tour.
- **Data import**: "Bulk import" and "Import jobs" are one sidebar item ("Data import"), active on every `/import/*` page; the jobs list stays one click away ("View import jobs"). No route was removed.
- **Harbour sidebar** (navy mode): gold only on the active item's bar; app name, monogram and section labels in white; section labels 12px; items in Open Sans Light; one collapse chevron instead of two plus a bar.

### Tests
- Unit: sidebar grouping (`src/layouts/sidebarGroups.test.js`).
- E2E: nav helper opens the Admin group when needed; role-matrix smoke checks admin links with the group open. Smoke 36/36 locally.

## [Unreleased] — Landing page: tighter layout (2026-11-20)

### Changed
- Less empty space on ngensaas.shop: content width 1240 → 1360 px (header, footer, resources and contact aligned to it); section padding cut from 112 px to 80 px; page about 10% shorter.
- FAQ: heading, intro and an "Ask a question" link across the top; questions in two independent columns instead of one column beside an empty one.
- Security band: short summary and a link to the security standards under the heading.

## [Unreleased] — Platform admin on ngensaas.shop: 500s on CRM pages (2026-11-20)

### Fixed
- **Platform operators signed in on the apex domain got a wall of 500s** ("Something went wrong on our side") on Dashboard, Enquiries, Clients, Enquiry inbox, Auto-approval, Channels, Users, Branches and notifications. Their account has no workspace, and production correctly refuses tenant data without one, but the API reported it as a 500 "Database unavailable".
  - API: a staff request from an account without a workspace now gets **403 `no_workspace`** with a plain message instead of a 500. The refusal itself is unchanged, and tenant isolation is not loosened.
  - Web: a platform admin without a workspace is sent from CRM pages to `/platform`. The sidebar shows only Platform, and the shell no longer loads CRM data, the notification bell or the quick-enquiry button for that account.
- No change for tenant users or for platform admins who belong to a workspace.

### Ops
- `saas-diagnostics` workflow also lists API 4xx/5xx for the last 24 hours, grouped by the page's host, status and path, and the API's deduplicated errors.

### Known (owner action)
- The wildcard certificate served for tenant subdomains (`*.ngensaas.shop`, Let's Encrypt) expired on 14 Nov 2026, so browsers show "Not secure" on alpha/bravo/…. It needs renewing by DNS-01 (or the records proxied through Cloudflare).

## [Unreleased] — Landing page redesign: Concept A · Editorial (2026-11-20)

### Changed
- **ngensaas.shop landing page rebuilt to the chosen "Editorial" concept**: white, square edges, thin self-hosted Inter Tight (`@fontsource-variable/inter-tight`), brand navy / blue / red. New copy leads with e-mail, WhatsApp and SMS lead capture and "a person always approves". Sections: hero with a lead-to-draft illustration (sample data), fact strip, four-step lead capture, workflow with a pipeline board, capabilities, security, pricing (from `MARKETING_PLANS`, with all footnotes), FAQ (all `MARKETING_FAQS`), resources, CTA band, contact form.
- **Brand bar is now a scroll-progress indicator** (`MarketingScrollProgress`): thin, fixed at the top; red fills over the first half of the page, blue over the second (ARIA progressbar).
- Marketing header and footer restyled to match; nav anchors now Lead capture / Workflow / Security / Pricing / FAQ / Contact.
- Hero/SEO copy updated in `marketingCopy.js` / `marketingSeo.js`.
- Kept: document meta + JSON-LD, cookie consent, CTA analytics, `/request-demo` and `/login` links, resources and contact sections. Older landing-only components (services grid, product stage, comparison table, etc.) are no longer rendered; their files remain for now.

## [Unreleased] — Deploy: ngensaas.shop 502 after deploys (2026-11-20)

### Fixed
- **ngensaas.shop answered 502 after a successful deploy.** The shared `hrms-nginx` container proxies the site to `logistics-crm-saas-web-1` by name and resolves it only at start/reload; each deploy recreates the web container with a new IP, so nginx kept proxying to the old one. `scripts/deploy-saas-remote.sh` now re-attaches nginx to the SaaS network and reloads it (after `nginx -t`; no config files changed) once local health passes.
- The public health check is now a hard gate (12 tries): a deploy no longer reports success while the public site is down, and it prints nginx diagnostics when it fails.
- Services stuck restarting are listed with their last log lines (e.g. `lead-ingest` without `INTERNAL_API_SECRET`, `LEAD_INGEST_WEBHOOK_TOKEN`, `LEAD_INGEST_ADMIN_TOKEN` and an AI provider key, which it requires in production).

## [Unreleased] — Server-side document numbers (2026-11-20)

**One database migration** (additive, with `.down.sql`): `20261120000001_document_numbering`. Runs with the normal `RUN_MIGRATIONS=true` start-up; no existing table or column changes.

### Fixed
- **Enquiry, quotation and invoice numbers could repeat, and some records had none.** Numbers such as `ENQ-000123-11/2026` were made by a counter kept in each user's browser (Settings → Document numbering also only changed the admin's own browser), so two people on different computers issued the same numbers, and enquiries created by the server — approved drafts, auto-approval, document extraction — got no number at all (their page showed the internal id).
  - New table `document_numbering` (workspace RLS, fail-closed): one row per workspace and document type with the format (prefix, digits, separator, date pattern, suffix, **time zone for the date**, default Asia/Kolkata) and the last number issued.
  - The server now assigns the number whenever a record is saved without one: `POST /api/enquiries`, `/api/quotations`, `/api/invoices`, draft approval (manual and automatic) and document extraction. The counter row is locked inside the saving transaction, so concurrent saves get different numbers and a failed save does not use one up. A number that already exists (typed by hand or issued by an old browser counter) is skipped.
  - A workspace's first server number continues after the highest number already in its records, so existing sequences carry on (e.g. after ENQ-000043 comes ENQ-000044).
  - A number typed into the form is still kept as entered (unchanged behaviour).
  - New `GET /api/settings/document-numbering` (all staff) and `PUT` (admin, boss; everything validated before anything is written; unknown time zones refused).
  - Settings → Document numbering, with the backend, reads and saves these server settings for the whole workspace (with the pinned save bar), shows the next number and lets managers set the next number. If an admin had customised the format in their browser, it is offered once to save for everyone. Local demo mode keeps the browser counter.
- Creating an invoice through the API without a payment status failed (default "Unpaid" is not a valid status); it now defaults to "Pending".

### Tests
- Rust: `numbering_api_tests` (continuation from existing numbers, skipping used numbers, typed numbers kept, 10 concurrent saves → 10 distinct numbers, separate per workspace; settings permissions, validation, invoice/quotation numbering), `numbering::tests`, `document_numbering::unit`; approved drafts get a number. 197 passing.
- Front end: `documentNumberingShared.test.js`; the lead-capture E2E suite now checks that an enquiry created from an approved draft shows its `ENQ-` number.

## [Unreleased] — Lead auto-capture: end-to-end journeys with demo videos (2026-11-18)

### Added
- **Playwright suite `lead-capture`** (`e2e/specs/lead-capture/`, `npm run test:e2e:lead-capture`): nine chapters covering the multichannel lead-capture module end to end against the real CRM API and `lead-ingest` service — channel registration and verification (e-mail, WhatsApp, SMS), client contact identifiers, e-mail / WhatsApp / SMS enquiries becoming drafts, review and approval, missing details and clarification, duplicate detection, follow-up linking with notification, unknown senders ignored, prompt-injection held at low confidence, and the manager's team inbox with a rule-based auto-approval policy (saved switched off, removed afterwards). Provider webhooks (Brevo inbound, Exotel WhatsApp / SMS) are posted directly, so no real mailbox or phone is needed. Each chapter asserts outcomes through the API.
- Each chapter is recorded as its own video at presentation speed (`E2E_DEMO_PACE`), with an on-screen cursor, highlight rings, captions, chapter title cards and a mock inbound-message card (`e2e/helpers/presenter.js`). Videos: `<E2E_REPORTS_DIR>/lead-capture/videos/NN-chapter.webm`. The suite signs in once per role (2 logins per run, within the 5-per-15-minutes limit).
- Enquiry inbox rows carry `data-testid="draft-row-<id>"`.

### Fixed
- **Opening any enquiry crashed the page** (blank screen) when the carrier-rates module is enabled: the market-rates panel used `Card` without importing it. ESLint's `no-undef` does not check JSX names, so this was not caught; a scan of all components found no other case.
- **Suspected duplicate drafts could not be resolved.** The inbox shows Approve / Reject on a draft flagged as a possible duplicate and asks the reviewer to reject the copy, but the API answered every action with 409 "changed by someone else". Reviewers can now reject, edit, park or approve a `DUPLICATE` draft (approve is for a wrong match). Automatic approval is unchanged: it still only considers `PENDING_REVIEW` drafts. Test: `duplicate_drafts_can_be_resolved_by_a_reviewer`.
- **Approve was disabled when a client wrote a date in words.** The extractor keeps dates as written ("05 Dec 2026", "28 Nov") and the enquiry stores them as text, but the review form demanded YYYY-MM-DD, showed the date box empty and blocked approval. The form now shows the written date as text and accepts it; an ISO-looking date must still be a real one, and clearing the box brings back the date picker. Nothing is guessed (no year is added).

### Known gaps (not changed here)
- ~~Enquiries created from approved drafts have no reference number~~ — fixed by server-side document numbers (2026-11-20).
- The text of a client's follow-up is recorded as an enquiry activity and announced in the notification bell, but no screen lists enquiry activities yet.

## [Unreleased] — Undo after delete, monthly targets, Settings save bar (2026-11-18)

Follow-ups the owner approved after the UI/UX P0 release. **Two database migrations** (both additive, with `.down.sql`): `20261118000001_recently_deleted` and `20261118000002_sales_targets`. They run with the normal `RUN_MIGRATIONS=true` start-up; no existing table or column changes.

### Added
- **Undo after delete** for clients, enquiries, quotations and invoices.
  - Deleting still removes the rows exactly as before, so lists, reports, counts and number sequences behave the same. In the same transaction the API keeps a snapshot of everything the delete removes (the record and the rows that cascade with it, e.g. an enquiry's lines, cargo lines, pricing assignments and activity; an invoice's items, payment intents and shipments) and of the links it clears (e.g. quotations that pointed at a deleted enquiry). New table `deleted_records` (tenant RLS, fail-closed policy). Snapshots older than 30 days are purged.
  - `DELETE /api/{clients|enquiries|quotations|invoices}/{id}` still answers **204**; it now also sends an `X-Undo-Id` header (exposed via CORS).
  - New `GET /api/recently-deleted` (managers see everyone's; other staff see their own) and `POST /api/recently-deleted/{id}/restore` (the person who deleted it, or a manager). Restore puts every row back and re-links only links that are still empty. It refuses with 409 rather than overwrite when a record with the same id or number was created meanwhile, when something it belongs to is also deleted, or after 30 days. Runs in the workspace's RLS transaction, so other workspaces' snapshots are invisible.
  - UI: after a delete, the toast offers **Undo** for 10 seconds. New **Recently deleted** page (menu, all staff roles) with a Restore button per item. Confirm dialogs now say the delete can be undone.
- **Monthly targets (UX-14).** New table `sales_targets` (tenant RLS; one row per month, metric and person, or team when `user_id` is NULL).
  - `GET /api/targets?month=YYYY-MM` returns team and per-person targets with this month's actual figures. A person's figures follow the Reports chain: enquiries they own, quotations on those enquiries, and paid invoices on those quotations. Salespeople see the team and their own row only.
  - `PUT /api/targets` (admin, boss) saves only the fields sent; blank clears a target; negative or non-numeric values are refused before anything is written; people from another workspace are refused.
  - New **Targets** page (admin, boss): month picker, a box per metric for the team and each salesperson, progress bars, and a pinned Save bar that sends only the boxes that changed.
  - `GET /api/analytics/dashboard` adds `periods.thisMonth.targets` (additive). The dashboard tiles show "Target 28 · 79% reached" with a bar; managers get a "Set / Edit monthly targets" link.
- **Pinned Settings save bar.** Sections with typed changes (E-mail sending, Application branding, Bulk import, Server address) report them to one bar at the bottom of Settings: "Unsaved changes in …" with **Save all** and **Discard**, and a warning before leaving the page with unsaved changes. Each section's own Save button still works. Switches that save immediately are not listed; the idle bar says so. Hidden for view-only users.

### Fixed
- Deleting a client that still has enquiries, quotations, invoices or shipments returned a misleading **404 "Client not found"**; it now returns **409** with a plain explanation. Same for the other three deletes if a record is still referenced.
- E-mail settings auto-save to the server as you type, but a failed save was only logged to the console. It now stays listed as unsaved in the Settings bar, and Save shows the error.
- In API mode the enquiry, quotation and invoice lists kept showing a deleted row until the page was refreshed; they now reload after a delete (the client list already did).

### Tests
- Rust: `recently_deleted_api_tests` (5: restore with children and links, invoice/quotation rows, client in use + number conflict, permissions + workspace isolation, 30-day expiry), `targets_api_tests` (2), `targets::unit` (2). 191 passing.
- Front end: `targetsShared.test.js`. e2e: `enquiries/undo-delete.spec.js`, `dashboard/targets-and-settings.spec.js`; existing client, quotation, invoice, enquiry and dashboard suites pass (55 tests).

## [Unreleased] — UI/UX "do next" items for non-technical users (2026-11-18)

From the UI/UX review (Claude Doc "UI/UX review"), all nine P0 items.

### Added
- **UX-03 Quick enquiry.** *New enquiry* now opens a one-screen form: customer, from, to, mode, direction, cargo and an optional ready date (about 1.4 screens instead of 7.6). It builds the same payload as the full form, so the enquiry is identical; pricing lines are derived from the cargo line as before. The submit button is guarded against double clicks. The nine-section form is one click away (*Open the full form instead*, `?form=full`). After saving, a toast offers *Add details*.
- **UX-05 "My day"** on the dashboard for sales, boss and admin: follow-ups due today or overdue, new enquiries not started, quotes sent 3+ days ago with no reply, enquiries whose validity ends within 7 days, plus a link to leads waiting in the enquiry inbox. Each line opens the record. Sales see their own and unassigned enquiries; boss and admin see the team.
  - New read-only endpoint `GET /api/analytics/my-day` (staff; pricing gets 403). Runs in the workspace's row-level-security transaction. Free-text follow-up / validity dates are ignored unless they start with an ISO date. Test: `my_day_lists_actions_for_the_right_people` (scope, workspace isolation, pricing refused).
- **UX-06 KPI context.** Each dashboard tile says it is an all-time figure, shows this month's number and the change on last month in words (*Up 20% on Oct (10)*).
  - `GET /api/analytics/dashboard` gains a `periods` field (`thisMonth` / `lastMonth`: label, enquiries, quotations, newClients, revenuePaid; pricing users get enquiries only). **Additive**; existing fields unchanged. Test: `dashboard_includes_this_month_and_last_month`.
- **UX-04 Save bar and drafts.** Enquiry and quotation forms keep Save / Reset / Back in a bar pinned to the bottom of the screen. New enquiry (full form) and new quotation autosave a draft **in this browser only** (per user and workspace, 7 days) and offer *Continue draft* / *Start fresh* next time; drafts are cleared on save and on logout. Nothing is sent to the server.
- **UX-02 Required fields.** Required fields carry a visible asterisk, a "(required)" text for screen readers and `aria-required`; forms show "Fields marked * are required". A failed save shows a summary of what to fix at the top, with links to each field, and messages clear as people type.

### Changed
- **UX-01 Plain language** across user pages: no API / JSON / FK / sync / token / server aggregates / build-time / Brevo-in-titles wording. Examples: *Doc ingest* → *Upload documents*; *Accounting sync* → *Accounting connection* (send modes shown as *When the invoice is paid* etc.; stored values unchanged); *Export GL CSV* → *Export for accounting (CSV)*; *Import / Export JSON* → *Import / Export users (file)*; lead-source codes shown as *Website, Phone call, E-mail, Referral, Quick enquiry, Other* (codes unchanged); freight hints explain POL/POD, FCL/LCL, airport and port codes. Help pages no longer show `{#anchor}` in headings. Settings: *Server address* and *Sample data* moved into a collapsed *Advanced settings for your IT team* section at the end (nothing removed); *Brevo (email)* → *E-mail sending*.
- **UX-08 Row actions** show a short word next to the icon on wide screens (View, Price, Assign, Edit, Delete); Delete sits apart from the others and still asks for confirmation. The full description stays as the tooltip and accessible name, so existing tests that find buttons by title still work. Line-item remove buttons stay icon-only.
- **UX-09 Survey banner** starts with no score chosen (it used to start at 8), uses 0–10 buttons, never shows on someone's first day on a device, and waits while the *Finish workspace setup* banner is on screen.
- Enquiry IDs no longer wrap onto three lines in the list.

### Fixed
- **UX-07 Accessibility**: logo wrappers no longer carry a forbidden `aria-label` (was on every page); list search and filter fields, Settings e-mail fields, Reports period fields and the upload file pickers now have labels. axe-core (WCAG 2 A/AA + best practice, serious/critical): **0** on the 21 pages checked, from 51.
- `npm run lint` ignored the Rust build output (`backend-rs/target`, bundled Swagger UI) and now treats `babel.config.js` / `metro.config.js` as Node files.

### Not done (and why)
- **Undo after delete** (part of UX-08): there is no restore endpoint, and adding soft delete changes the database schema; left for a decision. Delete still asks for confirmation first.
- **Settings sticky save bar** (part of UX-04): Settings saves card by card, so a single pinned Save would be misleading; tabs for Settings are UX-24.
- **Targets on KPI tiles** (part of UX-06): needs a place to store targets (schema change) — that is UX-14.

### Tests
- e2e: `specs/enquiries/quick-enquiry.spec.js` (error summary, create, double-click creates one). `EnquiriesListPage.openCreate()` now opens the full form so existing enquiry specs keep testing it; label updates in accounting / ingest / list-export specs.
- Unit: `quickEnquiryForm.test.js`, `dashboardInsights.test.js`.

## [Unreleased] — Go-live readiness (2026-11-17)

### Fixed
- **Dashboard charts empty and paid revenue $0 when connected to the server.** `GET /api/analytics/dashboard` now also returns `enquiryByStatus`, `revenuePaid` and a six-month `revenueTrend`, computed with the same rules as the web app, inside the workspace's row-level-security transaction. Pricing users get only enquiries assigned to them and no revenue figures (matching the web app's permissions). Additive change: existing fields unchanged. Test: `dashboard_api_tests.rs`.

### Added
- **Automatic backups** (`backup` service in `docker-compose.deploy.yml` and `docker-compose.prod.yml`): nightly database dump verified with `pg_restore --list`, role definitions (no passwords), upload volumes; 14-day retention; optional off-site copy with rclone; backs up at first start; `run --rm backup now` on demand.
- **Restore drill** built in: `run --rm backup drill` restores the newest backup into a throwaway server, compares tables, row-level security and migrations with the live database and prints RPO/RTO. First drill (development data): PASS.
- **Monitoring** (`monitor` service): API, portal API, lead intake and web health every minute, backup age and errors, backup-disk space; alerts after 3 failures and on recovery by webhook and/or Brevo e-mail; external heartbeat URL for whole-server outages.
- `scripts/staging-check.sh` — no-browser go-live check (health, headers, docs not public, CORS, sign-in, lists, dashboard, error hiding, lead webhook, sign-out, cross-workspace token refusal).
- `docs/pilot-runbook.md` — gates, staging test run, go-live day, customer onboarding, daily/weekly/monthly ops, rollback, incidents, exit criteria. `docs/backup-restore.md` rewritten for the new services.
- Fonts bundled with the app (Open Sans, IBM Plex, Geist, Archivo, Space Mono, Poppins via Fontsource) — the three-colour themes and marketing pages no longer call Google Fonts; `index.html` no longer has a render-blocking Google stylesheet. Optional font pairs still load from Google on demand.
- Icons: `FaIcon` draws the lean Harbour icon for 35 Font Awesome names; 6 without an equivalent (info/warning signs, edit, delete, add-user) stay Font Awesome.

### Removed
- Unused `apiEnqueueNotification` web-app call (`POST /api/integrations/notifications`, no server route; nothing called it). The web app now has no calls without a server route.

## [Unreleased] — Lanes, Desk and Manifest themes (2026-11-17)

### Added
- Three more navy / gold / white presets in the theme engine, from storyboard directions A–C. Harbour (navy) stays the default.
  - **Lanes** — transit-map chart room: the sidebar is a metro line with square stations, IBM Plex Sans + Mono, 4px rules. Opens in Navy.
  - **Desk** — keyboard-first paper desk: navy rail on white, gold highlighter on the active item and hovered rows, hard offset shadow on primary actions, Geist + Geist Mono. Opens in White.
  - **Manifest** — freight paperwork: double-ruled sheets, statuses as rubber stamps, gold index tab, bill-of-lading header, Archivo + Space Mono. Opens in Navy.
- Font pairs **Geist** and **Archivo + Space Mono**.
- Shared three-colour preset factory (`theme/presets/tricolor.js`); Harbour now uses it (values unchanged).
- Stable hook classes `lcm-card`, `lcm-badge--<tone>`, `lcm-btn--<variant>` and `app-nav-list` for theme chrome.

### Changed
- Choosing a three-colour preset applies its typeface and preferred mode (both still changeable afterwards). A workspace appearance saved without a font uses the preset's font.
- The palette clamp, chart palette, quick-enquiry button and Navy / White mode labels apply to the whole three-colour family (`data-tricolor`), not only Harbour. Other presets are unchanged.
- The quick-enquiry button is square in the three-colour family (it was still round under Harbour: a `clip-path: circle()` and the round-allowlist overrode the square rule).

### Verified
- All 30 screens with real API data in Lanes, Desk, Manifest and Harbour, each in Navy and White: only navy, gold and white; no text below 3:1; no rounded corners on any route.
- Selecting each preset from the Theme menu applies its look, fonts and mode and survives a reload; a fresh sign-in still gets Harbour Navy; FreightDesk is unaffected.

## [Unreleased] — Harbour fixes after local production check (2026-11-17)

### Fixed
- **Theme not applied in API mode.** The server reported every workspace's appearance as FreightDesk / light (column defaults and fallbacks), and the app applied it after sign-in on every load, overriding the Harbour default. Server defaults are now Harbour / dark.
- **"Sync to workspace" saved nothing.** `PUT /api/settings/appearance` only created an empty row. It now stores theme, colour mode, font, density, animation speed and brand colour (validated; malformed values ignored; `null` clears font / brand colour) and returns the stored values. Only workspace super admins and platform admins may change it, the same rule as the Settings screen; other roles get 403 (before, the call succeeded but did nothing).
- **Personal theme choice lost on reload.** A choice made in the Theme menu or Settings is remembered in the browser (`appearanceUserSet`) and is no longer overwritten by the workspace appearance; "Reset appearance" returns to the workspace default.
- Harbour coverage across the app: charts (theme-aware palette via `useChartColors`), quick-enquiry assistant (square gold button, flat panel), enquiry route banner, sign-in brand panel, two-word app name, gradient icon tiles, white text on gold fills, theme-menu active label on White. Verified on 30 screens plus sign-in, theme menu and quick-enquiry panel in both themes: only navy, gold and white (and blends of them), no text below 3:1 contrast.

### Database
- Migration `20261117000001_appearance_harbour_default`: column defaults `theme_id` → `harbour`, `color_mode` → `dark`; rows that are exactly the untouched old default (FreightDesk, light, no font, no brand colour) move to Harbour dark. Rows with any other value are unchanged. Down migration restores the old defaults the same way.

## [Unreleased] — Harbour theme (2026-11-17)

### Added
- **Harbour** theme preset, now the default: navy `#0A1F44`, classic gold `#D4AF37` and white only, Open Sans Light, square corners. Navy is the dark mode (default); the **White** theme is its light mode. The theme switch and Settings → Appearance label the modes Navy / White / Auto when Harbour is selected.
- Open Sans font pair (default). IBM Plex and the other pairs remain selectable.
- Harbour icon set in the app (`src/icons/harbour/`): 65 icons shipped as shape data and drawn by `HarbourIcon` — no SVG files or metadata in the bundle (about 3 KB gzipped). The sidebar uses it, with dedicated icons for shipments, customs, compliance, doc ingest, accounting and import.
- Theme presets can pin derived tokens (`pins`) to exact values; Harbour uses this to keep every ink on the three colours.
- Tests: `src/theme/harbour.test.js` (defaults, palette-only inks, contrast, icon data).

### Changed
- Default theme Harbour (was FreightDesk), default mode dark (was light), default font Open Sans (was IBM Plex).
- Stored settings v17: users still on the old default (FreightDesk with no custom colours) move to Harbour navy; anyone who chose another preset or customised colours keeps their choice. FreightDesk users can switch back in the theme menu.
- Under Harbour, older hard-coded Tailwind colours (slate, blue, red, green, amber) and decorative gradients are folded onto navy, gold and white. Other presets are unchanged. Error and warning emphasis uses gold on navy and navy on white instead of red.
- Font Awesome is no longer used for sidebar icons; it is still used elsewhere.

## [Unreleased] — Phase 1 hardening complete (2026-11-17)

### Security
- Billing and platform-admin endpoints accepted any signed token, including refresh tokens, revoked tokens and the MFA-pending token issued before the second factor — a platform admin's MFA could be skipped. They now use the shared sign-in check.
- Per-account sign-in lockout (10 failures / 15 minutes by default) on top of the per-IP limit; also applies to MFA codes; unknown accounts behave the same.
- Rate-limit counters are shared through Redis, so limits hold with several API instances.
- Error responses no longer include database, driver or file-system details; clients get a request id that matches the server log.
- Application traffic can run as a non-superuser database login (`lcm_api`), provisioned by the migration step from `DB_APP_PASSWORD`; switch with `DB_RUNTIME_USER` / `DB_RUNTIME_PASSWORD`. The test suite passes on it.
- Containers for the Rust services and the PDF service run as an unprivileged user; a one-shot `volume-init` service fixes ownership of existing upload volumes.
- Reports read inside a tenant transaction (row-level security enforced).
- `lcm-migrate` redacts passwords in its output.

### Changed
- `docker-compose.prod.yml` PgBouncer now builds its user list from `DB_*` variables like the deploy file (no committed userlist).

## [Unreleased] — Local production mode (2026-11-17)

### Added
- `scripts/local-up-prod.cmd` / `.ps1`: one-click production mode on a workstation (`docker-compose.prod.yml` + `docker-compose.prod.local.yml`, project `lcm-prod`). Creates `.env.prod.local`, generates missing local secrets and policy-compliant demo passwords once, installs the mkcert certificate, lists missing hosts entries, checks ports 80/8443, builds, waits for health, seeds, prints logins; `-Down` stops.

### Fixed
- `docker-compose.prod.yml` and `docker-compose.deploy.yml` were missing the phase 2 settings on `api`: `BREVO_SENDER_EMAIL`/`_NAME`, `APP_PUBLIC_URL`, `SELF_SERVE_SIGNUP_ENABLED`, `REQUIRE_SETTINGS_ENCRYPTION_KEY`, `PLATFORM_MANAGEMENT_TENANT_ID`/`PLATFORM_PRIMARY_ADMIN_ID`, QuickBooks/Zoho/Xero credentials, and the tenant-export volume. Without them a deployed server could not send invites with a sender, connect accounting software or keep workspace exports.
- `docker-compose.prod.local.yml`: lead-ingest refuses to start in production without real tokens and an AI key, which left it restarting forever; it now runs only when a key is set. Sign-up is off locally unless Brevo is configured.
- `.env.prod.local.example` named the QuickBooks variables `QUICKBOOKS_*`; the server reads `QBO_*`.

## [Unreleased] — Phase 2b: customs, compliance, accounting (2026-11-17)

### Added
- Customs partner jobs: `GET/POST /api/integrations/customs/jobs`, `GET/PATCH /jobs/{id}` (status history, document checklist, shipping bill / bill of entry numbers), `POST /jobs/{id}/handoff` (signed JSON to the partner's URL), `GET/PUT /settings` (admin only, shared secret encrypted), `POST /webhooks/{provider}` (partner status updates, HMAC-signed, 5-minute window).
- Enquiry compliance: `GET /api/compliance/enquiries/{id}/readiness` (documents for the direction/mode, missing HS code, UN/IMO for dangerous goods, client GSTIN/IEC), `POST .../apply-checklist` (reuses the open customs job and keeps ticked documents), `GET .../pack.pdf`.
- Accounting: QuickBooks Online and Zoho Books connect and disconnect (`/api/integrations/accounting/oauth/{quickbooks,zoho}/…`, Zoho data centre selectable, tokens encrypted at rest); `GET /api/invoices/export/gl.csv` (balanced debit/credit lines, paid/unpaid and date filters, formula-injection safe); `GET /api/integrations/accounting/tally/export.zip` (TallyPrime masters + sales vouchers + import steps).

### Security
- Xero connect: the callback trusted an unsigned workspace id in the OAuth `state`, so a third party could link their Xero organisation to someone else's workspace. States are now signed, bound to the provider, expire after 10 minutes and are single-use (Redis); only admins can connect or disconnect.
- New outbound HTTP guard for partner URLs: https only in production, private/loopback/link-local/metadata addresses refused, resolved address pinned, redirects not followed.

### Known gaps
- Invoices are not yet pushed to QuickBooks, Zoho Books or Xero (the worker adapters are placeholders); exports work today.

## [Unreleased] — Security fixes + local stack (2026-11-16)

### Security
- Staff users (`POST/PUT /api/users`): role must be sales, pricing, boss or admin; a boss can no longer create or edit admins; only a super admin can grant super-admin; nobody can demote themselves; new passwords must meet the password policy (12+ chars, upper case, digit, symbol) and short ones are rejected instead of silently ignored. The user form checks the same rules.
- Demo-request approval no longer e-mails the temporary password. The prospect gets a one-time "set your password" link (7 days); the console shows the temporary password only if the e-mail could not be sent. The contact name in the e-mail is HTML-escaped.
- Accepting an invite for an account that was created but never signed into now sets that account's password (used by the setup link).

### Local development
- `docker-compose.yml` now also runs `lead-ingest` (:8090, fake model by default) and `worker-auto-approve`, with local defaults for `INTERNAL_API_SECRET`, `SETTINGS_ENCRYPTION_KEY` and `APP_PUBLIC_URL`; the web app uses the `alpha` workspace on localhost.
- `scripts/local-up.ps1`: build, start, wait for health, seed demo data, print logins.

## [Unreleased] — Phase 2a: missing server endpoints (2026-11-16)

### Added
- E-mail templates: list (was an empty stub), create, update (creates when missing — the web app shows built-in defaults that are not stored yet), delete (keeps one default per category).
- `POST /api/app/nps`; team invites (`POST/GET /api/app/invites`, `DELETE /api/app/invites/{id}`, public `POST /api/app/invites/activate`) with hashed single-use 7-day tokens and the password policy; "Invite by e-mail" and pending invitations on the Users page.
- `POST /api/brevo/send` and `POST /api/invoices/{id}/share/brevo` (invoice + BL/AWB/CMR PDFs rendered on the server). The configured sender is always used; recipients ≤ 50, attachments ≤ 15 MB.
- `GET /api/import-jobs/{id}/rejections`; the import worker now writes a CSV of rejected rows with the reason (formula-injection safe).
- Platform: `PATCH /api/platform/tenants/{id}` (name, status, plan, modules), platform-access grant/revoke (primary platform admin only, management workspace only, off until configured), `POST /api/platform/tenants/{id}/export` + download (zip of JSON lines per table, credentials redacted).
- Self-serve sign-up: `POST /api/public/signup` (reserved/taken slugs refused, 3 per e-mail per day, 48 h token) and `/verify` (provisions a 14-day sandbox, temporary password must be changed).
- Migration `20261116200001_seed_plans` (starter / growth / business).

### Fixed
- Tenant provisioning failed on databases without plans (foreign-key error); it now uses an existing plan.
- Platform console: admin list was always empty (response shape); editing a tenant re-enabled every module.
- Users page text claimed portal passwords are the MD5 of the e-mail (the server generates random ones).

### Security
- Brevo API keys encrypted at rest (`SETTINGS_ENCRYPTION_KEY`); key hint computed from the decrypted key.
- Only a super admin may change the workspace Brevo account (previously any staff user could).

## [Unreleased] — Phase 1d: automation screens in the web app (2026-11-16)

### Added
- `/automation/inbox` — enquiry review inbox; `/automation/channels` — sales channel registration and verification; `/automation/policies` — auto-approval policies, branches and run log (admin/boss only); client contacts card on the client page; notification bell in the header. API client in `src/services/automationApi.js`.

### Fixed
- lead-ingest: two copies of the same enquiry processed at the same moment could both become new drafts. Duplicate checks and draft submission are now serialised per client (transaction-scoped advisory lock).
- lead-ingest: with only `LEAD_INGEST_DATABASE_URL` set, migrations could run against the database named in the generic `DATABASE_DIRECT_URL`.
- Draft notifications showed internal field codes.

### Security
- Removed debug instrumentation (from the baseline) that posted session state and login-failure details from every user's browser to `http://127.0.0.1:7338`.

## [Unreleased] — Phase 1c: lead-ingest microservice (2026-11-16)

### Added
- `lead-ingest` service (`backend-rs/crates/lead-ingest`, ADR-0004): webhooks for Brevo inbound e-mail and Exotel WhatsApp/SMS, normalisation, inbound-proof channel verification, CRM identity resolution over the signed internal API, classification + extraction with Claude or OpenAI (automatic fallback; strict JSON schema; deterministic fake provider for dev/CI, refused in production), prompt-injection confidence cap, grounding filter, duplicate detection (same body, conversation, shipment fingerprint), follow-up linking to open enquiries, attachment metadata checks + optional ClamAV, job queue with leases, exponential backoff and dead-letter table, admin API for failed jobs, Prometheus metrics, retention purge. Own schema `lead_ingest` with its own migration history.
- Outbox e-mail delivery in `worker-auto-approve` (`lcm_enquiry::notify`): Brevo transactional API, RLS per tenant, `SKIP LOCKED`, retries then `failed`, HTML-escaped templates.
- Docker image `logistics-crm-lead-ingest` (Dockerfile + CI matrix in the patch), compose services in `docker-compose.deploy.yml` / `docker-compose.prod.yml`, nginx route `/hooks/leads/{email|whatsapp|sms}`.
- End-to-end test that drives a real crm-api over HTTP from the lead-ingest pipeline.

### Changed
- Grounding treats a stated container type or sea-only Incoterm (FOB/FAS/CFR/CIF) as evidence of ocean freight.
- crm-api test helpers shared between automation test modules (test-only).

### Operator notes
- New env: see PROGRESS.md owner actions 6–7. The service runs its own migrations on start (advisory-locked; disable with `LEAD_INGEST_RUN_MIGRATIONS=false`).

## [Unreleased] — Phase 1b: enquiry automation, CRM side (2026-11-16)

### Added
- Migration `20261116000002_enquiry_automation` (branches, sales channels, client contact identifiers, draft lifecycle, draft events, enquiry activities, auto-approval policies and runs, user notifications).
- `lcm-enquiry` crate (shared enquiry write path + automation domain rules) and `worker-auto-approve`.
- Staff API under `/api/automation/*`, `/api/me/channels*`, `/api/clients/{id}/contact-identifiers*`, `/api/branches*`, `/api/users/{id}/branch`, `/api/notifications*`.
- Signed internal API `/internal/v1/*` for the lead-ingest service (see `integration-contract-v1.md`).
- More handlers run inside RLS tenant transactions.

### Changed
- Enquiry draft statuses use the lifecycle vocabulary (`PENDING_REVIEW`, `NEEDS_CLARIFICATION`, `APPROVED`, `AUTO_APPROVED`, `REJECTED`, `DUPLICATE`); legacy endpoints keep their response shape.
- `POST /api/enquiries` no longer returns raw database errors.

### Operator notes
- Set `INTERNAL_API_SECRET` (≥ 32 chars) on crm-api; deploy `worker-auto-approve` (in deploy compose; CI patch publishes the image).

## Phase 1a: enforced database isolation (2026-11-16)

### Security
- **RLS enforced (C1, ADR-0002):** new migration `20261116000001_rls_enforce` adds the `lcm_app` role, replaces every tenant policy with a fail-closed `lcm_tenant_isolation` policy (54 tables, including 7 that had none), and makes all views `security_invoker`. Tenant transactions now `SET LOCAL ROLE lcm_app` and set `app.tenant_id` via a bound parameter.
- Clients, enquiries, quotations, invoices and shipments handlers run their tenant data access inside RLS-enforced transactions; RLS setup failures now return 500 instead of being ignored.
- `lcm-db` re-embeds migrations whenever `migrations/` changes (new `build.rs`).

### Operator notes
- The migration runs automatically (`RUN_MIGRATIONS=true` / `schema-migrate`). Emergency rollback without a code change: set `DB_RLS_ROLE=` (empty) on crm-api.

## Phase 0 security fixes (2026-11-16)

### Security
- **Tenant isolation (C2):** `/api/clients` list/get/update read-back are scoped to the authenticated user's tenant. Requests whose Host subdomain or `X-Tenant-Slug` names another workspace now get `403` on every staff and portal endpoint. Joins to `clients`/`invoices` are tenant-qualified; quote→enquiry document context is tenant-scoped; location overrides are pinned to the user's tenant (platform admins excepted).
- **Sessions (H3/H4):** portal API accepts only `access` tokens and enforces the JTI denylist. `/api/auth/refresh` checks the denylist and user existence, issues tenant-bound access tokens and **rotates** the refresh token (response now also includes `refresh_token` for mobile clients). Logout denylists tokens for their real remaining lifetime.
- **Rate limiting (H2):** client IP comes from the trusted proxy hop (`TRUSTED_PROXY_HOPS`, default `1`; `2` in the VPS deploy) instead of the spoofable left-most `X-Forwarded-For`; limiter memory is bounded.
- **Inbound webhooks (H5):** in production the tenant comes only from `tenant_inbound_routes`; unrouted messages are acknowledged and dropped; responses no longer include `tenantId`.
- **Seeding (C3):** `lcm-seed` rejects missing/published/weak passwords unless `DEMO_SEED_ALLOW_WEAK_PASSWORDS=true` (local dev compose only) and no longer prints passwords; deploy scripts and CI have no password defaults and keep seed output out of logs.
- Constant-time public quotation token check (M2); enquiry-draft accept validates client ownership (M3); startup error log when `SETTINGS_ENCRYPTION_KEY` is missing (H6).

### Deployment
- `worker-inbound` added to the Rust Dockerfile; CI publishes one image per worker; `docker-compose.deploy.yml` now runs bulk-import, doc-extract, accounting, webhooks and inbound workers with the upload volumes they need. `docker-compose.prod.yml` gains `worker-inbound` and `worker-webhooks`.
- CI runs on pull requests; DB-backed Rust tests fail (not skip) in CI; migrations run before unit tests.
- `.gitignore` now covers `.env*`, `.tmp-*`, debug logs; new root `.dockerignore`.

### Breaking / operator action
- Deploys require `DEMO_PORTAL_PASSWORD` and `DEMO_STAFF_PASSWORD` secrets that pass the password policy.
- Staff whose browser sends a different workspace's Host/`X-Tenant-Slug` than their account now receive `403` instead of silently seeing their own data.
