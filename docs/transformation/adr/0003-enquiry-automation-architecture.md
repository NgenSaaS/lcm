# ADR-0003: AI-assisted multi-channel enquiry automation

- Status: Accepted (2026-11-16) — implemented (CRM side + lead-ingest, see ADR-0004)
- Owner decisions: Exotel for WhatsApp + SMS, Brevo inbound for e-mail (more mailbox providers later);
  Claude **and** OpenAI behind one provider abstraction.

## Context

Sales members receive freight enquiries on their official e-mail, WhatsApp Business number and SMS
number. Today these are retyped into the CRM. The existing `lcm-inbound` engine accepts webhooks,
but does not know which sales member received a message, does not check the sender is a client,
uses a generic schema, and drops most parsed fields on approval.

## Decision

Split responsibilities between the CRM (source of truth) and an independently deployable
**lead-ingest** microservice.

| Concern | Owner | Where |
|---|---|---|
| Branches, sales members, registered receiving channels + verification | CRM | `branches`, `users.branch_id`, `sales_channels`, `sales_channel_events` |
| Client contact identifiers (who may send on behalf of a client) | CRM | `client_contact_identifiers` (backfilled from client records) |
| Enquiry drafts, lifecycle, history, approval policy, approval runs | CRM | `enquiry_drafts` (extended), `enquiry_draft_events`, `auto_approval_policies`, `auto_approval_runs` |
| Follow-ups on existing enquiries | CRM | `enquiry_activities` |
| In-app + e-mail notifications to sales members | CRM | `user_notifications`, `notification_outbox` |
| Provider webhooks, normalisation, raw messages, attachments, classification, extraction, duplicate detection, processing jobs, retries, DLQ | lead-ingest | own schema `lead_ingest.*` |

### Flow

1. Provider webhook → lead-ingest (signature/token verified) → normalised `InboundMessage`, stored
   idempotently on `(provider, provider_message_id)`.
2. lead-ingest → CRM `POST /internal/v1/identity/resolve {channel, recipient, sender}`.
   The CRM returns `accept` only when the **recipient** is an active, verified, monitored sales
   channel and the **sender** address/number (never the display name) is an active contact of an
   active client. Unknown senders never produce drafts.
3. Classification (9 categories) and extraction run on untrusted input with schema-validated JSON
   output. Only `NEW_FREIGHT_ENQUIRY`, `NEW_SALES_LEAD`, `QUOTATION_REQUEST` create drafts;
   follow-ups / negotiation / status / booking messages are linked to an existing enquiry via
   `POST /internal/v1/enquiry-activities`.
4. Duplicate check (conversation key + recent drafts for the client) → `POST /internal/v1/enquiry-drafts`
   (idempotent on `sourceRef`). The CRM recomputes missing mandatory fields itself, stores the draft,
   writes history, and notifies the sales member (in-app + e-mail outbox).
5. The sales member reviews in the Enquiry Inbox: edit, approve, reject, request clarification.
6. `worker-auto-approve` evaluates thresholds and approves eligible drafts.

### Channel verification ("inbound proof")

Registering an identifier yields a one-time code `LCM-123456` (hashed at rest, 30-minute expiry,
attempt-limited). The channel is verified when a message containing the code arrives **at that
identifier through the provider webhook**. This proves both ownership and that the provider routing
reaches the CRM, works identically for e-mail/WhatsApp/SMS, and needs no outbound templates.
Monitoring (`monitoring_enabled`) is only possible on verified channels (DB check constraint). An
identifier can be active for only one owner across all tenants (unique partial index).

### Auto-approval rules (deterministic; AI never approves)

- Policy precedence **Sales member > Branch > Global**; no policy ⇒ disabled.
- Trigger: `pending eligible drafts > threshold` (strictly greater).
- Eligible: status `PENDING_REVIEW`; no human action/edit (`manual_touch = false`); classification in
  the policy's categories; confidence ≥ minimum; no missing mandatory fields (if required); not a
  duplicate; client active; sales member valid; older than the grace period (default 15 min).
- Quantity: oldest eligible first, enough to bring the eligible backlog back to the threshold,
  capped by `max_approvals_per_run`, processed in `max_batch_size` savepoint batches.
- Concurrency: per-member transaction advisory lock, `FOR UPDATE SKIP LOCKED` listing, re-check of
  every safeguard under the row lock, optimistic `version`. Manual approval/rejection always wins;
  a rejected draft is never revisited.
- Every run is recorded (`auto_approval_runs`, with skip reasons); failures retry with backoff and
  end as a `failed` run row (dead letter).

### Single write path

Enquiry creation moved into the `lcm-enquiry` crate (`create_enquiry`). The UI handler, manual draft
approval and auto-approval all use it, so drafts never bypass CRM rules. Extracted values are only
written to lookup-coded columns when they are valid codes; anything else is preserved in remarks.

### Service-to-service security

`/internal/v1/*` is not exposed by nginx and requires an HMAC-SHA256 request signature over
timestamp, method, path+query and body hash (`lcm_auth::service_auth`, secret
`INTERNAL_API_SECRET` ≥ 32 chars, 5-minute replay window). It is exempt from per-IP rate limiting.
All tenant work runs in RLS-enforced tenant transactions (ADR-0002).

## Consequences

- New CRM tables are tenant-isolated by the same fail-closed RLS policy (migration
  `20261116000002_enquiry_automation`).
- Legacy `/api/app/enquiry-drafts` endpoints keep working and now delegate to the shared approval
  path; legacy statuses were migrated (`pending → PENDING_REVIEW`, `accepted → APPROVED`,
  `rejected → REJECTED`).
- The old in-process `lcm-inbound` parse remains until lead-ingest replaces it; its drafts are
  created without a sales owner/client and therefore are never auto-approved.
