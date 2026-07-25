# Email sender trust checklist (Brevo / SPF / DKIM)

For each tenant custom or Brevo sender domain:

1. Publish SPF including Brevo’s include (per Brevo docs for the region).
2. Publish DKIM CNAMEs Brevo provides.
3. Publish DMARC (`p=none` → `quarantine` once clean).
4. Confirm bounce/complaint handling in Brevo dashboard.
5. Optional: point Brevo inbound/webhook to `POST /api/app/inbound/brevo` with `tenantSlug`.

Inbound bounce/complaint stats API is not wired yet; use Brevo UI until product need justifies an inbound stats route.
