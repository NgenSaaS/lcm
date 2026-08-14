# Email sender trust checklist (Brevo / SPF / DKIM)

For each tenant custom or Brevo sender domain:

1. Publish SPF including Brevo’s include (per Brevo docs for the region).
2. Publish DKIM CNAMEs Brevo provides.
3. Publish DMARC (`p=none` → `quarantine` once clean).
4. Confirm bounce/complaint handling in Brevo dashboard.
5. Optional: point Brevo inbound/webhook to `POST /api/v1/webhooks/inbound/email` (or legacy `POST /api/app/inbound/brevo`) with shared token `INBOUND_WEBHOOK_TOKEN` and optional `tenantSlug`. See [`integrations/inbound-message-parsing.md`](integrations/inbound-message-parsing.md).

Inbound bounce/complaint stats API is not wired yet; use Brevo UI until product need justifies an inbound stats route.
