# Rust rewrite cutover runbook

## Goals

- Existing SPA unchanged (`VITE_API_BASE_URL=""`, `/api/*` paths, cookies + CSRF).
- Same Postgres (Alembic through `033`, then sqlx additive).
- Blue/green via ALB / nginx gateway flip.

## Dual-run (staging)

1. Deploy Python API + Rust `crm-api` + `portal-api` + workers + Redpanda/MSK.
2. Point edge to [`docker/nginx-rust-gateway.conf`](../../docker/nginx-rust-gateway.conf) (or ALB rules).
3. Expand location blocks cohort-by-cohort as contract tests pass.
4. Soak: auth, CRM lists, portal, billing subscription, import enqueue.

## Contract gates

- Diff live `/openapi.json` vs [`contracts/openapi.v1.json`](../../contracts/openapi.v1.json).
- Playwright e2e against gateway `:8090`.
- Tenant isolation: wrong-tenant JWT must 401/empty.

## Production cutover

1. Freeze Python feature work; port hotfixes to Rust.
2. Ensure `RUN_MIGRATIONS=true` once against `DATABASE_DIRECT_URL`.
3. Flip ALB default + path rules to 100% Rust targets.
4. Keep WeasyPrint sidecar (`WEASYPRINT_SERVICE_URL`).
5. Rollback: retarget ALB to Python task definition / compose `api` service.

## Decommission

1. Remove FastAPI `api` service from compose/ECS.
2. Archive `backend/` as read-only reference.
3. Squash Alembic schema into sqlx `0001_baseline.sql` in a maintenance window.
4. Disable Redis job queues; Kafka-only workers.

## Observability checklist

- `/api/health` + `/api/health/ready` (postgres, redis, kafka)
- `/metrics` (Prometheus)
- JSON logs with request/tenant IDs
- Kafka consumer lag dashboards
