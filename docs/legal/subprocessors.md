# Subprocessors

> **COUNSEL DRAFT — keep current; notify customers of material changes per DPA.**

| Subprocessor | Purpose | Typical region |
|--------------|---------|----------------|
| Cloud / VPS host (e.g. deployment provider) | Application hosting, storage | [Insert] |
| PostgreSQL / managed DB (if used) | Primary data store | [Insert] |
| Redis host (if separate) | Cache, queues, rate limits | [Insert] |
| Brevo (Sendinblue) | Transactional email | Per Brevo DPA |
| Stripe | Subscription billing (when enabled) | Per Stripe DPA |
| Sentry (optional) | Error monitoring | Per Sentry DPA |
| Docker Hub / CI (GitHub Actions) | Build and image distribution | Per provider |

Update this list when vendors change. Do not list vendors you do not actually use.
