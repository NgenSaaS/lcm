"""External API v1 — API-key authenticated CRM resources.

## Auth
- Header `X-API-Key: lcm_…` or `Authorization: Bearer lcm_…`
- Keys are created in Settings → API keys (requires Business plan `api_access`)
- Secrets are shown once at creation; stored as SHA-256 hashes

## Scopes
- `read` — all read endpoints
- `read:clients`, `read:enquiries`, `read:quotations`, `read:shipments`
- `admin` / `*` — full access

## Endpoints
| Method | Path | Scope |
|--------|------|-------|
| GET | `/api/v1/clients` | read:clients |
| GET | `/api/v1/enquiries` | read:enquiries |
| GET | `/api/v1/quotations` | read:quotations |
| GET | `/api/v1/shipments` | read:shipments |

Query: `limit` (1–200), `offset`.

## Rate limits
Same SlowAPI limits as the rest of the API. Prefer server-side caching for high-volume sync.

## Webhooks
Configure under Settings → Webhooks. Deliveries are signed with HMAC-SHA256 in
`X-LCM-Signature` over the raw JSON body. Events include `client.created` (more
events added as emitters land). Retries use exponential backoff; status `dead`
after 8 failures.

## Changelog policy
- Additive changes preferred within `/api/v1`
- Breaking changes require `/api/v2` and a deprecation window
"""
