# ADR-0004: lead-ingest service design

- Status: Accepted (2026-11-16)
- Related: ADR-0003 (responsibility split), `integration-contract-v1.md` (internal API)

## Context

ADR-0003 makes the CRM the source of truth for channels, clients, drafts and approvals, and puts raw
message processing in a separate service. This ADR records how that service is built.

## Decisions

1. **Same Rust workspace, separate binary and image** (`crates/lead-ingest`). Shares
   `lcm-auth::service_auth` (request signing) and `lcm-enquiry::automation` (classification codes,
   `ExtractedEnquiry`) so the contract cannot drift. Deployable and scalable on its own.
2. **Own schema, own migration history.** Tables live in `lead_ingest.*`; `_sqlx_migrations` lives
   there too. It may share the CRM's Postgres server but never reads or writes CRM tables — every
   CRM interaction goes through the signed `/internal/v1/*` API. No RLS in this schema: it is not
   reachable from tenant-facing code, rows carry `tenant_id` only once the CRM has resolved it.
   Migrations are serialised with an advisory lock (several replicas may start together).
3. **Webhooks only store.** A webhook authenticates (constant-time token; optional IP allow-list
   behind `TRUSTED_PROXY_HOPS`), normalises, and writes message + attachments metadata + job + audit
   in one transaction, deduplicated on `(provider, provider_message_id)`. It returns 200 quickly;
   on a DB error it returns 503 so the provider retries. Nothing partial is committed.
4. **Job queue in Postgres** (`message_processing_jobs`): `FOR UPDATE SKIP LOCKED` claims with a
   lease; crashed workers' leases expire and jobs are reclaimed; exponential backoff (30 s doubling,
   1 h cap); after `LEAD_INGEST_MAX_ATTEMPTS` the job moves to `failed_processing_jobs` (DLQ) and can
   be requeued through the admin API. The pipeline is idempotent (terminal messages are skipped,
   CRM draft/activity creation is idempotent on the message id).
5. **Order of checks** — cheapest and safest first, AI last:
   verification code → recipient is a verified, monitored sales channel → sender is a registered
   contact of an active client (display names ignored) → LLM. Rejected messages never reach the LLM
   and never create drafts.
6. **LLM output is untrusted.** Claude (forced tool call) or OpenAI (strict `json_schema`) behind
   `LlmProvider`; transient errors fall back to the other provider. Output is schema-parsed; if
   injection is suspected, confidence is capped at 0.5 (below every auto-approval minimum). A
   grounding pass drops any extracted value the message text does not support, and records it.
   The model never approves anything; approval stays with CRM rules (ADR-0003).
7. **Duplicates and follow-ups.** Same body from the same sender within 24 h, same conversation, or
   matching shipment fingerprint against the client's drafts in the last 72 h → the CRM draft is
   created as `DUPLICATE` pointing at the original (visible, never silently dropped). Follow-up
   classifications attach an activity to an open enquiry (reference, conversation, or unique route
   match) or go to `NEEDS_REVIEW`; they never create a new enquiry.
8. **Attachments are metadata-only in v1**: allow-list by extension/content type, size cap, magic-byte
   check and ClamAV `INSTREAM` when `CLAMAV_ADDR` is set; otherwise `scan_unavailable`.
9. **Retention**: raw messages and derived rows are purged after `LEAD_INGEST_RETENTION_DAYS`
   (default 180). The CRM keeps drafts/enquiries under its own retention.
10. **Notifications** to sales members are written by the CRM (in-app + `notification_outbox`) in
    the same transaction as the draft; `worker-auto-approve` delivers the e-mails via Brevo.

## Consequences

- One more image and service to operate; its failures never block CRM requests (the CRM only serves
  the internal API).
- If the CRM is down, messages stay queued and retry with backoff; nothing is lost.
- Public exposure is limited to three nginx paths `/hooks/leads/{email,whatsapp,sms}`.
- Not yet done: downloading attachment content from providers, per-tenant Brevo sender settings,
  additional mailbox providers (Gmail/Microsoft Graph).
