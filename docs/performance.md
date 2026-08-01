# Performance architecture

For **Rust Docker / CI build times** (local `lcm-prod`, multi-bin image, GHA cache), see [`performance-build.md`](performance-build.md).

## Connection pooling (PgBouncer)

The API connects through **PgBouncer** in Docker (`transaction` pool mode). Migrations use a **direct** Postgres URL.

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | App traffic → `pgbouncer:5432` |
| `DATABASE_DIRECT_URL` | Alembic / DDL → `postgres:5432` |
| `DATABASE_READ_URL` | Optional read replica for analytics |

Host port: **6432** → PgBouncer.

## API workers

| Variable | Default (prod) |
|----------|----------------|
| `UVICORN_WORKERS` | 4 |

## SQLAlchemy pool (per worker)

| Variable | Default |
|----------|---------|
| `DB_POOL_SIZE` | 5 |
| `DB_MAX_OVERFLOW` | 10 |

Keep `(pool_size + max_overflow) × UVICORN_WORKERS` near PgBouncer `DEFAULT_POOL_SIZE` (60 in compose). PgBouncer holds the real Postgres connection budget.

## Caching (Redis)

| Key pattern | TTL |
|-------------|-----|
| `crm:*:count` | 300s |
| `crm:*:page:*` | 90s |
| `crm:user:auth:{id}` | 300s |
| `crm:app_shell:v1` | 180s |
| `crm:reports:{hash}` | 90s |

## List page size

Default API/UI page size is **100** rows (`DEFAULT_LIST_LIMIT`). Max per request remains 500.

## Response compression

FastAPI `GZipMiddleware` compresses responses ≥ 1 KB.

## List reads

- Slim views: `v_enquiries_list`, `v_quotations_list`, `v_invoices_list`
- Keyset cursor: `nextCursor` query param
- Offset cap: 10,000

## Reporting

- Materialized views: `mv_rpt_*` (migration `012_report_mv`)
- Refresh: app startup + after demo seed replace
- API: `GET /api/analytics/reports`
- Uses `get_read_db()` when `DATABASE_READ_URL` is set

## Frontend

- React Query for dashboard/reports
- `DataTable` virtualizes at 80+ rows
- List pages: cursor load-more

## Load testing

Industry-standard **k6** suite: [`loadtest/README.md`](../loadtest/README.md)  
Campaign runbook: [`load-test-campaign-runbook.md`](load-test-campaign-runbook.md)  
RoE: [`security-roe-load-pen.md`](security-roe-load-pen.md)

```bash
# Quick Python sanity (list + bootstrap)
python backend/scripts/benchmark_list_endpoints.py
python backend/scripts/load_test.py --workers 20 --requests 30

# k6 (preferred for SLOs / CI)
cd loadtest && k6 run -e BASE_URL=http://127.0.0.1:8000 -e LOAD_EMAIL=admin@demo.com -e LOAD_PASSWORD=... k6/smoke.js
```

## Production read replica

Set on the VPS:

```env
DATABASE_READ_URL=postgresql+psycopg://user:pass@replica-host:5432/logistics
```

When unset, analytics use the primary database.
