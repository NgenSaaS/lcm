# FastAPI → Rust rewrite notes

See plan implementation under:

- [`backend-rs/`](../../backend-rs/) — Axum + sqlx workspace
- [`migrations.md`](./migrations.md) — baseline SQL + sqlx (no Alembic on this branch)
- [`python-backend-archive.md`](./python-backend-archive.md) — `main` / tag `archive/python-backend` ownership
- [`contracts/openapi.v1.json`](../../contracts/openapi.v1.json) — golden API contract
- [`docker-compose.rust.yml`](../../docker-compose.rust.yml) — Redpanda + Rust services + gateway
- [`docker/nginx-rust-gateway.conf`](../../docker/nginx-rust-gateway.conf) — strangler routing
- [`infra/terraform/`](../../infra/terraform/) — AWS modules
- [`cutover.md`](./cutover.md) — production cutover runbook

## Docs / simulator

Non-production `crm-api` serves Swagger UI at `/docs` and schema at `/openapi.json` (FastAPI parity). Disabled when `ENVIRONMENT=production`.
