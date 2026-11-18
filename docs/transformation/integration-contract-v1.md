# CRM ⇄ lead-ingest integration contract (v1)

All requests: `Content-Type: application/json`, headers `X-LCM-Timestamp: <unix seconds>` and
`X-LCM-Signature: v1=<hex HMAC-SHA256(INTERNAL_API_SECRET, "{ts}\n{METHOD}\n{path?query}\n{hex sha256(body)}")>`.
Errors: `401 invalid_signature`, `503 internal_api_not_configured`, `400 invalid_body`, `422 draft_rejected`.

## POST /internal/v1/identity/resolve
Request `{ "channel": "email|whatsapp|sms", "recipient": "...", "sender": "..." }`
Response `decision` ∈ `accept | unknown_recipient | recipient_not_monitored | unknown_sender | inactive_client | invalid_identifier`.
On `accept`: `tenantId, branchId, salesUserId, salesChannelId, clientId, clientName, contactIdentifierId, contactName, recipient, sender` (normalised).

## POST /internal/v1/channels/verify-inbound
`{ "channel", "recipient", "text" }` → `{ "verified": true, "salesChannelId" }` when `text` contains the pending `LCM-######` code for that recipient.

## POST /internal/v1/enquiry-drafts
```json
{ "tenantId": "...", "salesUserId": "...", "clientId": "...", "contactIdentifierId": "...",
  "channel": "email", "sourceRef": "lim_…", "conversationKey": "…",
  "classification": "NEW_FREIGHT_ENQUIRY", "confidence": 0.91, "fieldConfidence": { "origin": 0.98 },
  "extracted": { "origin": "Chennai", "destination": "Hamburg", "transportMode": "sea", "...": null },
  "duplicateOfDraftId": null, "senderIdentifier": "ops@client.com", "subject": "RFQ 1x40HC" }
```
`201 { draftId, status, created: true, missingFields }` — or `200 { …, created: false }` when `sourceRef` was already submitted (idempotent).
`extracted` keys: companyName, contactName, contactEmail, contactPhone, direction, origin, originCountry, destination, destinationCountry, pol, pod, transportMode, loadType, containerType, containerQuantity, commodity, grossWeightKg, volumeCbm, packages, dimensions, incoterms, cargoReadyDate, shipmentDate, requiredServices[], targetRate, currency, quotationDeadline, specialInstructions, summary. Unknown values must be `null` — never guessed.

## POST /internal/v1/enquiry-activities
`{ tenantId, enquiryId, kind: inbound_followup|rate_negotiation|status_request|booking_confirmation, channel, sourceRef, summary, detail, salesUserId }` → `{ recorded, duplicate }` (idempotent on `sourceRef`).

## GET /internal/v1/enquiries/candidates?tenantId=&clientId=&limit=
Open enquiries for the client from the last 120 days: `{ items: [{ id, reference, status, origin, destination, commodity, transportMode, createdAt }] }`.

## GET /internal/v1/enquiry-drafts/recent?tenantId=&clientId=&hours=
`{ items: [{ id, status, extracted, conversationKey, createdAt }] }` for duplicate detection.

## Events (lead-ingest → bus, for observability/consumers)
`lead.message.received`, `lead.message.classified`, `lead.draft.submitted`, `lead.followup.linked`, `lead.message.rejected` — payload always includes `messageId`, `tenantId` (when known), `channel`, `occurredAt`.
