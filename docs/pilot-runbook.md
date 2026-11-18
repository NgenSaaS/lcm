# Pilot runbook — staging test run, go-live, onboarding, rollback

The order to take the CRM from staging to the first pilot customers, and how to run it day
to day. Details live in the linked documents; this page is the sequence and the gates.

| Gate | Pass when | Who |
|---|---|---|
| 0. Owner configuration | Owner actions 1–12 in [`transformation/PROGRESS.md`](transformation/PROGRESS.md#owner-actions-required) done on `staging` | Owner |
| 1. Staging deployed | CI green on the staging branch; `docker compose ps` all healthy; migrations applied | Owner |
| 2. Staging test run | Every step in "Staging test run" below passes | Engineering |
| 3. Backups and alerts proven | One backup, one restore drill and one alert test on staging | Engineering |
| 4. Production deployed | Same as 1 on `production`, plus `scripts/staging-check.sh` with 0 failures | Owner + Engineering |
| 5. Pilot onboarded | Each pilot customer's checklist below signed off | Owner + customer |

## 1. Staging test run

Run in this order; stop at the first failure.

1. **CI** — the pushed branch is green: Rust format, Clippy, all backend tests with a real database
   (`LCM_REQUIRE_DB_TESTS=1`), front-end tests, build.
2. **Go-live check** (2 minutes, no browser):
   ```bash
   BASE=https://alpha.<staging-domain> OTHER_BASE=https://bravo.<staging-domain> \
   EXPECT_ENV=staging STAFF_EMAIL=<staging admin> STAFF_PASSWORD='<…>' \
   ./scripts/staging-check.sh
   ```
   Checks health, database and Redis, HTTPS/HSTS/CSP and other headers, API docs not public,
   CORS, sign-in, every main list, the dashboard figures, error messages, the lead webhook
   refusing unsigned calls, sign-out, and that a token from one workspace is refused on another.
   Use an account without MFA. Exit code = number of failures.
3. **Browser suites** (Playwright, existing):
   ```powershell
   $env:E2E_BASE_URL = "https://alpha.<staging-domain>"; $env:E2E_TENANT_SLUG = "alpha"
   npm run test:e2e:staging
   npm run test:e2e:portal
   ```
4. **Lead intake end to end** — send a WhatsApp message to the staging Exotel number and an
   e-mail to the staging Brevo inbox from a known client contact:
   - each appears in **Enquiry inbox** as a draft within a minute, with the client matched;
   - approve one, ask a question on the other;
   - a message from an unknown number appears **without** a draft;
   - sending the same message twice is flagged as a possible duplicate, not duplicated.
5. **Money path** — enquiry → price → quote sent → client accepts on the portal → booking →
   invoice → payment recorded → dashboard shows the paid revenue in this month.
6. **Look** — sign in fresh: Harbour (navy) is the default; switch to Lanes, Desk, Manifest and back.
7. **Two workspaces** — same contact e-mail in `alpha` and `bravo`: neither sees the other's
   clients, quotes or invoices ([pilot-provisioning-checklist.md](pilot-provisioning-checklist.md#isolation-smoke-every-new-environment)).

## 2. Backups and alerts (staging, then production)

- [ ] `docker compose -f docker-compose.deploy.yml run --rm backup now` succeeds.
- [ ] `docker compose -f docker-compose.deploy.yml run --rm backup drill` prints **drill PASS**; paste its line into [backup-restore.md](backup-restore.md#restore-drill-log).
- [ ] Off-site copy configured (`BACKUP_RCLONE_REMOTE`) and the files are visible in the bucket.
- [ ] Alerts: set `ALERT_WEBHOOK_URL` and/or `ALERT_EMAIL_TO`, then `docker compose stop portal-api`;
      a **DOWN: portal-api** alert arrives within ~3 minutes; `docker compose start portal-api` → **RECOVERED**.
- [ ] External heartbeat (`ALERT_HEARTBEAT_URL`, e.g. a free healthchecks.io check with a 5-minute grace)
      — this is the only alert that fires if the whole server is down.

## 3. Go-live day (production)

1. Announce a 30-minute window to nobody yet (no customers on production).
2. Before deploying: `docker compose -f docker-compose.deploy.yml run --rm backup now`.
3. Deploy the release tag; the API applies migrations on start.
4. `./scripts/staging-check.sh` against production (`EXPECT_ENV=production`): 0 failures.
5. Sign in as platform admin, open `/platform`, confirm the demo workspaces use strong passwords.
6. Watch `docker compose logs -f api lead-ingest` for 15 minutes; no errors.

## 4. Onboarding a pilot customer

Per customer, about one working day:

1. **Workspace** — create it in `/platform` (slug, legal name, plan); invite their admin (activation link, not a password).
2. **Channels** — add their Exotel number(s) and Brevo inbox to `tenant_inbound_routes`; register them under **Sales channels**; send a test message on each.
3. **Data** — **Bulk import** clients and contacts (duplicates are skipped, never merged); spot-check 10 records with them.
4. **People** — invite their team; set roles (sales, pricing, boss/branch head); MFA on.
5. **Rules** — review **Approval rules** with the branch head; start with everything needing a person.
6. **Look and e-mail** — workspace look (default Harbour), logo, Brevo sender, quote e-mail template; send one test quote to yourself.
7. **Training** — 45 minutes: inbox → review draft → price → send quote → portal acceptance; give them the support contact.
8. **Sign-off** — [pilot-provisioning-checklist.md](pilot-provisioning-checklist.md#sign-off) table, plus the success measures for the pilot (e.g. reply time to enquiries, quotes sent per week) recorded as a baseline.

Track the pilots in the tenant table in [launch-five-tenants.md](launch-five-tenants.md).

## 5. Running the pilot

| When | What |
|---|---|
| Daily | Read alerts; `docker compose ps`; skim `logs --since 24h api lead-ingest` for errors |
| Weekly | Lead-ingest failures (`/admin/failed` on lead-ingest) requeued or explained; disk space; a value review call with each pilot |
| Monthly | Restore drill (`backup drill`) logged in [backup-restore.md](backup-restore.md); rotate any shared credentials that changed hands |

## 6. Rollback

- **App only** (bad release, no migration in it): redeploy the previous `IMAGE_TAG` —
  `IMAGE_TAG=<previous> docker compose -f docker-compose.deploy.yml up -d`.
- **Release with a migration**: every migration has a `.down.sql`; prefer redeploying the previous
  tag after running the down migration for that version with `lcm-migrate`. If data was damaged,
  restore the pre-deploy backup ([backup-restore.md](backup-restore.md#full-restore-disaster-recovery)).
- **Restricted DB login problem** (API cannot connect after enabling `lcm_api`): remove the two
  `DB_RUNTIME_*` lines from `.env` and `up -d` — the API goes back to the owner login.
- **Lead intake misbehaving**: `docker compose stop lead-ingest` — messages wait at Exotel/Brevo
  retries; staff keep working; start it again after the fix.
- After any rollback: `staging-check.sh` again, then tell affected pilots what happened and what changed.

## 7. Incidents and support

Severity, response targets and escalation: [support-severity.md](support-severity.md).

| Role | Name | Contact |
|---|---|---|
| Incident owner | _[owner to fill]_ | _[phone / WhatsApp]_ |
| Engineering on call | _[owner to fill]_ | _[phone]_ |
| Platform admin | _[owner to fill]_ | _[e-mail]_ |

Customer message for an S1/S2 (send within the response target):

> We are aware of a problem affecting _[what]_ since _[time IST]_. Your data is safe. We are working
> on it and will update you by _[time]_. — _[name]_

## 8. Leaving the pilot (general availability)

- [ ] 4 weeks with no S1 and no cross-workspace issue
- [ ] Two monthly restore drills passed
- [ ] Invoice push to the customers' accounting system working (needs sandbox credentials first)
- [ ] Each pilot's success measures improved against their baseline
- [ ] Marketing site live on the chosen domain
