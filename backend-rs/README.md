# Logistics CRM — Rust backend (Axum + sqlx)

Workspace for the CRM API (this branch). FastAPI lives on **`main`** / ngenfreight only.

## Binaries

| Binary | Port | Role |
|--------|------|------|
| `crm-api` | 8080 | Staff CRM, auth, billing, platform, import enqueue |
| `portal-api` | 8081 | Client portal microservice (`/api/portal/*`), shared Postgres |
| `lcm-migrate` | — | Baseline bootstrap + sqlx migrate |
| `lcm-seed` | — | Platform + demo tenant bootstrap |
| `worker-bulk-import` | — | Consumes `lcm.bulk-import` |
| `worker-webhooks` | — | Consumes `lcm.webhooks.outbound` |
| `worker-accounting` | — | Outbox poll + `lcm.accounting.sync` |
| `worker-inbound` | — | Consumes `lcm.inbound.parse` (deep enquiry extraction) |

## Local run

```bash
cd backend-rs
cargo run -p crm-api
# docs: http://127.0.0.1:8080/docs
```

Env (see root `.env` / compose):

- `DATABASE_URL` — via PgBouncer (`postgres://...@pgbouncer:5432/...`)
- `DATABASE_DIRECT_URL` — direct Postgres for `RUN_MIGRATIONS=true` / `lcm-migrate`
- `REDIS_URL`, `JWT_SECRET`, `KAFKA_BROKERS`, `ENVIRONMENT`

## Migrations

Greenfield: `cargo run -p lcm-migrate -- upgrade` applies [`schema/baseline_033.sql`](schema/baseline_033.sql) when `public.users` is missing, then sqlx under `migrations/`. See [`docs/rust-rewrite/migrations.md`](../docs/rust-rewrite/migrations.md).

`RUN_MIGRATIONS=true` on crm-api runs the same upgrade path.

## Production hardening

- Security: CSRF, rate limits, headers, CORS allowlist, prod startup guards, JWT denylist fail-closed, RLS on writes
- Migrations: `cargo run -p lcm-migrate -- upgrade`
- Tests: unit libs, OpenAPI contract CI
- Events: Redis Streams cross-process (`stream:lcm.*`); outbox table for accounting
- Inbound: Brevo/Exotel webhooks → `lcm-inbound` parse engine → enquiry drafts (see `docs/integrations/inbound-message-parsing.md`)
- Docs/simulator: `/docs` (non-prod)
- Cutover: `docs/rust-rewrite/cutover.md` + ASVS L2 checklist
