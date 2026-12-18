# Inbound Message Parsing Engine

Automated ingestion of customer enquiries from **Brevo (email)**, **Exotel WhatsApp**, and **Exotel SMS** into multi-tenant enquiry drafts.

## Endpoints

| Method | Path | Provider |
|--------|------|----------|
| POST | `/api/v1/webhooks/inbound/email` | Brevo |
| POST | `/api/v1/webhooks/inbound/whatsapp` | Exotel |
| POST | `/api/v1/webhooks/inbound/sms` | Exotel |
| POST | `/api/app/inbound/brevo` | Brevo (legacy alias) |

CSRF-exempt. Auth via shared token (required in production):

- Header `Authorization: Bearer <token>`
- Header `X-Inbound-Token` / `X-Webhook-Token`
- Query `?token=`

Optional IP allowlist: `INBOUND_WEBHOOK_IP_ALLOWLIST=1.2.3.4,5.6.7.*`

## Behaviour

1. Verify token / IP (< few ms).
2. Parse JSON or `application/x-www-form-urlencoded` without blocking on LLM.
3. Resolve tenant: payload `tenantSlug` → host subdomain → `tenant_inbound_routes` (routing number / inbox) → default tenant.
4. Idempotent insert on `(tenant_id, provider, provider_message_id)`.
5. Return **HTTP 200** immediately (`accepted` / `duplicate`).
6. Deep parse asynchronously (Tokio spawn + `lcm.inbound.parse` worker):
   - **Tier 1:** labeled contact-form regex
   - **Tier 2:** LLM JSON mode (`INBOUND_LLM_*`) with heuristic fallback
7. Persist `inbound_messages.parsed_json` + `enquiry_drafts` row for staff review.

## Env

```bash
INBOUND_WEBHOOK_TOKEN=...
INBOUND_WEBHOOK_IP_ALLOWLIST=
INBOUND_LLM_ENABLED=false
INBOUND_LLM_API_URL=          # OpenAI-compatible chat completions
INBOUND_LLM_API_KEY=
INBOUND_LLM_MODEL=gpt-4o-mini
INBOUND_LLM_TIMEOUT_SECS=20
```

## Tenant routing

```sql
INSERT INTO tenant_inbound_routes (id, tenant_id, channel, routing_key, label)
VALUES ('tir_1', 't_acme', 'sms', '+918000111222', 'Exotel DID');
-- channel: email | whatsapp | sms | any
```

## Crate layout

- `lcm-inbound` — parsers, extraction, auth, persistence helpers
- `crm-api` — webhook handlers
- `worker-inbound` — Redis stream consumer for durable deep parse
