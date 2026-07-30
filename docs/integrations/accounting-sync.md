# Accounting sync (QBO / Zoho Books / Xero / TallyPrime)

**Module:** `accounting_sync` (depends on `invoices`)  
**UI:** `/accounting/settings`  
**Prep / product feature — not SOC 2 attestation.**

## Canonical event schema

| Event | When enqueued | Payload (core) |
|-------|---------------|----------------|
| `invoice.create` | Invoice create if `syncMode=on_issued`, or manual push | `id`, `invoiceId`, `clientId`, `clientName`, `companyName`, `gstTaxId`, `date`, `currency`, `totalAmount`, `lines[]`, tax |
| `invoice.update` | Reserved (v1 amendment = block edit) | same |
| `payment.create` | Razorpay/`invoice.paid` if `syncMode=on_paid` (or `on_issued`) | invoice payload + `amount` / `currency` / `paymentIntentId` |

**Idempotency key:** `{tenant_id}:{entity_type}:{entity_id}:{event}:{suffix}` — payment suffix prefers **freight payment intent id** (multiple payments per invoice).  
**Outbox status:** `pending` → `processing` → `delivered` | `dead` (max 8 attempts, exponential backoff; respects Xero `Retry-After`).  
**Remote map:** `(tenant, provider, entity_type, local_id)` → `remote_id` (payment `local_id` = payment intent id when present).

## Offline / rollback — GL CSV

`GET /api/invoices/export/gl.csv` remains the **offline Tally/books path** and **rollback** when live sync is down or mis-mapped.

**When to use CSV instead of live sync**

1. Tenant not yet OAuth-connected (pilot / CA review).
2. Live provider returns repeated dead-letter jobs — pause `enabled`, export GL CSV + Tally XML zip, import offline, then fix mappings.
3. Rollback after a bad live push — do **not** re-push duplicates; export CSV for the date range and reconcile in books, then dead-letter retry only after remotes are cleaned.

Prefer CSV/XML export before flipping a tenant to live OAuth in production.

## Providers

| Provider | Auth | Sync |
|----------|------|------|
| `fake` | none | Dry-run remote ids (tests / pilots) |
| `quickbooks` | Intuit OAuth (`QUICKBOOKS_CLIENT_*`, redirect) | Customer, Invoice, Payment (INR/USD); 401 refresh |
| `zoho_books` | Zoho OAuth + DC `in`/`com`/`eu` | Contact, Invoice, Payment; GSTIN when DC=`in` |
| `xero` | Xero OAuth2 (`XERO_CLIENT_*`, redirect) + `org_id`=tenantId | Contact, ACCREC Invoice, Payment; TaxType + Account Code mappings; `Idempotency-Key`; optional webhooks |
| `tally_prime` | none / agent | XML `prime_v1` + zip export; agent ACK |

### Xero setup

1. Create a Xero app (confidential) with redirect  
   `{ROOT_URL}/api/integrations/accounting/oauth/xero/callback`
2. Scopes: `openid profile email accounting.transactions accounting.contacts accounting.settings.read offline_access`
3. Set `XERO_CLIENT_ID`, `XERO_CLIENT_SECRET`, `XERO_REDIRECT_URI` (and pass through Docker `api.environment`).
4. Optional webhooks: `XERO_WEBHOOK_KEY` + URL  
   `{ROOT_URL}/api/integrations/accounting/webhooks/xero` (HMAC `x-xero-signature`).
5. In Settings → Accounting: Connect Xero, map `salesAccount` / `bankAccount` (Account **Codes**), `defaultTaxType` (e.g. `NONE` / regional OUTPUT).
6. Demo Company soak: ≥50 invoice + payment pushes; confirm no duplicate remotes.

Webhook behaviour is **status enrichment only** (e.g. mark paid) — never overwrites CRM line amounts from books.

## Phase exits

- **P0:** Settings UI + outbox/dead-letter + fake process — shipped.
- **P1/P2:** Connect sandbox OAuth; soak checklist below.
- **P3A:** Tally XML zip + ledger mappings.
- **P3B:** [`agents/tally-sync/`](../../agents/tally-sync/README.md).
- **P4:** `blockSyncedEdits` default true; audit actions `accounting.*`.
- **Xero:** Adapter + OAuth + webhooks + payment-intent idempotency — shipped (Partial until marketplace soak).

### Amendment / payments / credit notes (P4)

- Synced invoices: edit blocked when `blockSyncedEdits` (void/reissue).
- `payment.create` payload uses payment **delta** (`amount` / paid increment), not full invoice total when available.
- Credit notes: enqueue when the product exposes credit-note entities (placeholder — not yet a first-class CRM type).
- Books→LCM: Xero webhooks supported for status; prefer LCM→books push as source of truth for amounts.

### Sandbox soak (QBO / Zoho / Xero)

1. Configure env client id/secret + redirect to `/api/integrations/accounting/oauth/.../callback`.
2. Enable module; Connect from Settings.
3. Sync ≥50 invoices + payments; confirm zero duplicate remotes in `accounting_remote_ids`.
4. RoE: OAuth callbacks and books APIs only on staging — see [security-roe-load-pen.md](../security-roe-load-pen.md).

### Marketplace (later)

See [accounting-marketplace-checklist.md](accounting-marketplace-checklist.md).

## TallyPrime CA import (3A)

1. Map `salesAccount` (and AR/bank for future receipts).
2. Download single XML or **Tally XML zip**.
3. TallyPrime → Import Data → Vouchers (not legacy ERP9-only flows).
4. Company exclusive mode recommended.

## Agent claim API (3B)

- `GET /api/integrations/accounting/agent/jobs`
- `POST /api/integrations/accounting/agent/jobs/{id}/ack` `{ remoteId, error?, meta? }`
