# Accounting sync (QBO / Zoho Books / TallyPrime)

**Module:** `accounting_sync` (depends on `invoices`)  
**UI:** `/accounting/settings`  
**Prep / product feature — not SOC 2 attestation.**

## Canonical event schema

| Event | When enqueued | Payload (core) |
|-------|---------------|----------------|
| `invoice.create` | Invoice create if `syncMode=on_issued`, or manual push | `id`, `invoiceId`, `clientId`, `clientName`, `companyName`, `gstTaxId`, `date`, `currency`, `totalAmount`, `lines[]`, tax |
| `invoice.update` | Reserved (v1 amendment = block edit) | same |
| `payment.create` | Razorpay/`invoice.paid` if `syncMode=on_paid` (or `on_issued`) | invoice payload + `amount` / `currency` payment delta |

**Idempotency key:** `{tenant_id}:{entity_type}:{entity_id}:{event}:{suffix}`  
**Outbox status:** `pending` → `processing` → `delivered` | `dead` (max 8 attempts, exponential backoff).  
**Remote map:** `(tenant, provider, entity_type, local_id)` → `remote_id`.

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
| `tally_prime` | none / agent | XML `prime_v1` + zip export; agent ACK |

## Phase exits

- **P0:** Settings UI + outbox/dead-letter + fake process — shipped.
- **P1/P2:** Connect sandbox OAuth; soak checklist below.
- **P3A:** Tally XML zip + ledger mappings.
- **P3B:** [`agents/tally-sync/`](../../agents/tally-sync/README.md).
- **P4:** `blockSyncedEdits` default true; audit actions `accounting.*`.

### Amendment / payments / credit notes (P4)

- Synced invoices: edit blocked when `blockSyncedEdits` (void/reissue).
- `payment.create` payload uses payment **delta** (`amount` / paid increment), not full invoice total when available.
- Credit notes: enqueue when the product exposes credit-note entities (placeholder — not yet a first-class CRM type).
- Optional books→LCM payment webhooks: deferred; prefer LCM→books push for v1.

### Sandbox soak (QBO / Zoho)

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
