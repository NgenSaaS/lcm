# Customs partner integration (ICEGATE / CHA)

LCM does **not** file on ICEGATE directly. Filing (Bill of Entry / Shipping Bill) stays with a CHA or customs SaaS partner. LCM stores job references, snapshots enquiry data for handoff, and accepts signed status callbacks.

## Concepts

| LCM | Partner / ICEGATE |
|-----|-------------------|
| `customs_jobs` row | CHA job / ICEGATE filing |
| `billOfEntryNo` / `shippingBillNo` / `icegateRef` | Filing numbers |
| Handoff webhook / POST | Partner intake |
| Status webhook | Partner updates LCM |

Providers: `manual` (no outbound HTTP) and `generic_webhook` (HMAC-signed POST to `handoffUrl`).

## Staff APIs (JWT / cookie session)

Module gate: `customs_partner` (depends on `enquiries`).

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/integrations/customs/jobs` | Paginated list (`limit`/`offset`, `hasMore`/`total`) |
| POST | `/api/integrations/customs/jobs` | Create (`enquiryId` optional → snapshot from enquiry) |
| GET | `/api/integrations/customs/jobs/{id}` | Detail |
| PATCH | `/api/integrations/customs/jobs/{id}` | Update refs / checklist / status |
| POST | `/api/integrations/customs/jobs/{id}/handoff` | Mark handed off + emit webhooks + optional partner POST |
| GET/PUT | `/api/integrations/customs/settings` | Provider, URLs, webhook secret |

### Create from enquiry

```json
POST /api/integrations/customs/jobs
{ "enquiryId": "enq_…", "direction": "import" }
```

`direction` is inferred from clearance flags when omitted (`destination` → import, `origin` → export).

### Handoff payload (outbound)

Event name: `customs.job_handed_off`

```json
{
  "event": "customs.job_handed_off",
  "jobId": "cj_…",
  "tenantId": "t_…",
  "direction": "import",
  "status": "handed_off",
  "enquiryId": "…",
  "clientId": "…",
  "snapshot": { "hsCode": "…", "gstTaxId": "…", "iecCode": "…" },
  "docChecklist": [{ "code": "commercial_invoice", "label": "…", "attached": false }],
  "handedOffAt": "2026-07-28T12:00:00Z"
}
```

For `generic_webhook`, LCM POSTs this JSON to `handoffUrl` with:

- `Content-Type: application/json`
- `X-LCM-Event: customs.job_handed_off`
- `X-LCM-Job-Id: {jobId}`
- `X-LCM-Signature: hex(HMAC-SHA256(body, webhook_secret))` when a secret is configured

Tenant outbound webhooks (Settings → webhooks) also receive the same event when subscribed.

## Partner inbound status webhook

CSRF-exempt:

```http
POST /api/integrations/customs/webhooks/{provider}
Content-Type: application/json
X-LCM-Signature: <hex hmac sha256 of raw body>
```

`provider` is `manual` or `generic_webhook`.

```json
{
  "jobId": "cj_…",
  "tenantId": "t_…",
  "status": "filed",
  "partnerJobId": "partner-123",
  "billOfEntryNo": "BE123",
  "shippingBillNo": null,
  "icegateRef": "ICE-…",
  "note": "Filed on ICEGATE"
}
```

Allowed `status` values: `draft`, `handed_off`, `filed`, `assessed`, `cleared`, `held`, `cancelled`.

**Signature:** required in production, or whenever a tenant webhook secret is configured. Header may be `X-LCM-Signature` or `X-Customs-Signature`.

**Idempotency:** partners may resend the same status; LCM overwrites refs and appends status history.

Call the tenant host (e.g. `https://{slug}.example.com/api/integrations/customs/webhooks/generic_webhook`).

## Settings UI

Staff: **Customs → Partner settings** (`/customs/settings`).

- Provider, enabled flag
- Handoff URL, portal URL template (`{jobId}`, `{partnerJobId}`, `{icegateRef}`)
- Webhook signing secret (write-only; blank keeps existing)

## Non-goals

- Native BE/SB XML generation or ICEGATE login/session automation
- Duty assessment / payment rails
- Claiming CORVI / CargoWise customs parity
