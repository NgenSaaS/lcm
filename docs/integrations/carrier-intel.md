# Carrier intel integrations

Multi-provider **rates assist** + **shipment visibility** for LCM. This does not replace CRM with a TMS or booking marketplace.

## Tracks

| Track | Providers | CRM surface |
|-------|-----------|-------------|
| Commercial | SeaRates / AirRates (indicative), CargoAi CargoCONNECT (live air) | Enquiry / Quotation rate panels |
| Visibility | Vizion (ocean milestones), MarineTraffic (AIS), AirLabs (flight), FedEx/DHL (parcel) | Shipment edit modal |

Module gate: tenant module `carrier_intel` (depends on `shipments`). Rates UI also expects sales modules (`enquiries` / `quotations`).

## Environment

| Variable | Purpose |
|----------|---------|
| `FEDEX_CLIENT_ID` / `FEDEX_CLIENT_SECRET` / `FEDEX_ENABLED` | Parcel track (client_credentials OAuth) |
| `DHL_API_KEY` | Parcel track |
| `SEARATES_API_KEY` / `SEARATES_ENABLED` | Logistics Explorer Get Rates |
| `VIZION_API_KEY` / `VIZION_WEBHOOK_SECRET` / `VIZION_ENABLED` | Container subscribe + inbound HMAC |
| `MARINETRAFFIC_API_KEY` / `MARINETRAFFIC_ENABLED` | Single-vessel AIS poll |
| `AIRLABS_API_KEY` / `AIRLABS_ENABLED` | Flight status / position |
| `CARGOAI_API_KEY` or `CARGOAI_CLIENT_ID`+`CARGOAI_CLIENT_SECRET` / `CARGOAI_ENABLED` | Schedules, rates, AWB track, gated book |
| `ROOT_URL` | Public HTTPS base for Vizion callbacks (`{ROOT_URL}/api/integrations/webhooks/vizion`) |
| `RATE_QUOTE_CACHE_TTL_MINUTES` | Default 30 |
| `POSITION_CACHE_MIN_MINUTES` | Min interval between AIS/flight polls (default 15) |
| `PROVIDER_DAILY_POSITION_CAP` | Per-tenant daily position calls (default 200) |

All keys stay **server-side**. Providers return `status: not_configured` when keys/flags are off.

## Staff APIs (module `carrier_intel`)

- `GET /api/integrations/carrier-intel/providers` — configured flags
- `POST /api/integrations/vizion/subscribe` — `{ shipmentId, containerId?, billOfLading?, carrierScac? }`
- `POST /api/integrations/rates/search` — SeaRates or CargoAi (`provider`)
- `POST /api/integrations/positions/refresh` — MarineTraffic / AirLabs
- `POST /api/integrations/cargoai/schedules`
- `POST /api/integrations/cargoai/book` — requires `confirm: true` (never silent)
- Existing: `POST /api/integrations/carriers/track` (FedEx/DHL; module `shipments`)

## Inbound webhooks

- `POST /api/integrations/webhooks/vizion` — CSRF-exempt; HMAC via `VIZION_WEBHOOK_SECRET` (`X-Vizion-Signature` / `X-Signature`). Tenant resolved from subscription `external_ref`, not trusted payload tenant.

Callback URLs must be LCM public URL only (SSRF: do not allow arbitrary callback hosts from clients).

## Credit burn

Calls are logged to `provider_usage_logs`. Position refresh enforces daily cap + min interval cache.

## Events

- `shipment.status_changed` — carrier track apply, Vizion webhook, **and** staff status PATCH
- `shipment.position_updated` — AIS / flight position writes

## Ops notes

1. Enable `carrier_intel` for the demo tenant (Settings → Modules) if rows exist with it off.
2. Flip `*_ENABLED=true` only after keys are set.
3. For Vizion alpha: create sea shipment → set container → Subscribe → send fixture webhook.
4. Market rates never auto-apply to invoices; operator confirms quote lines.
