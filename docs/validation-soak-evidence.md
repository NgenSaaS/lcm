# Validation soak evidence (lcm-prod)

**Date:** 2026-07-31  
**Stack:** `docker compose -p lcm-prod` (prod + local overrides), HTTPS `:8443`

## 1. Demo bulk seed (`seed-full`)

Command:

```text
docker compose -p lcm-prod … --profile seed-full run --rm demo-seed-full
```

Result: alpha / bravo / charlie **re-seeded** with `BULK_COUNT=75`.

| Tenant  | invoices | clients | shipments |
|---------|----------|---------|-----------|
| alpha   | 80       | 80      | 79        |
| bravo   | 80       | 80      | 79        |
| charlie | 80       | 80      | 79        |

## 2. Carrier intel (SPA routes)

| Route | Result |
|-------|--------|
| `GET /api/integrations/carrier-intel/providers` | 200 — providers list with `configured` flags |
| `POST /api/integrations/carriers/track` (`carrier`+`trackingNumber`) | 200 — demo FedEx track (`not_configured` without keys) |
| `POST /api/integrations/rates/search` | 200 — demo SeaRates quotes |

Live FedEx/DHL/SeaRates smoke deferred until API keys are set in env.

## 3. Fake accounting soak

1. `PUT …/accounting/settings` → `provider=fake`, `enabled=true`, `syncMode=manual` → `connected: true`
2. `GET …/accounting/health` → `ok: true`, `provider: fake`
3. Enqueued **55** invoices via `POST …/sync/invoices/{id}` → `queued_ok=55`
4. `worker-accounting` drained outbox:

| outbox status | count |
|---------------|-------|
| delivered     | 55    |

| remote entity_type | count |
|--------------------|-------|
| customer           | 55    |
| invoice            | 55    |

Duplicate remote groups: **0**.

## Sign-off

- Seed visualization volume: **pass**
- Carrier UI routes (no 404): **pass** (demo path)
- Fake accounting ≥50 delivered + remotes: **pass**
