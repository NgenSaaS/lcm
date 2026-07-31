# Logistics CRM — Rust backend (Axum + sqlx)

Workspace implementing the FastAPI → Rust cloud-native rewrite (strangler).

## Binaries

| Binary | Port | Role |
|--------|------|------|
| `crm-api` | 8080 | Staff CRM, auth, billing, platform, import enqueue |
| `portal-api` | 8081 | Client portal microservice (`/api/portal/*`), shared Postgres |
| `worker-bulk-import` | — | Consumes `lcm.bulk-import` |
| `worker-webhooks` | — | Consumes `lcm.webhooks.outbound` |
| `worker-accounting` | — | Outbox poll + `lcm.accounting.sync` |

## Local run

```bash
cd backend-rs
cargo run -p crm-api
# docs: http://127.0.0.1:8080/docs
```

Env (see root `.env` / compose):

- `DATABASE_URL` — via PgBouncer (`postgres://...@pgbouncer:5432/...`)
- `DATABASE_DIRECT_URL` — direct Postgres for `RUN_MIGRATIONS=true`
- `REDIS_URL`, `JWT_SECRET`, `KAFKA_BROKERS`, `ENVIRONMENT`

## Compose dual-run

```bash
docker compose -f docker-compose.yml -f docker-compose.rust.yml up --build
# Gateway: http://localhost:8090  (portal + migrated paths → Rust; else Python)
```

## Migrations

Alembic remains source of truth through `033_carrier_intel`. sqlx owns additive migrations under `migrations/` (e.g. `kafka_outbox`). Set `RUN_MIGRATIONS=true` on crm-api startup.

## Contract

Golden OpenAPI: [`../contracts/openapi.v1.json`](../contracts/openapi.v1.json)
