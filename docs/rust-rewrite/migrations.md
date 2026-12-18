# sqlx migrate + baseline bootstrap

## Ownership

| Era | Tool |
|-----|------|
| Frozen CRM base schema (Alembic 001→head, historically through `033` + later heads) | [`backend-rs/schema/baseline_033.sql`](../../backend-rs/schema/baseline_033.sql) via `lcm-migrate bootstrap` |
| Additive revisions | **sqlx migrate** under [`backend-rs/migrations/`](../../backend-rs/migrations/) |

Marker migration (checksum frozen — do not edit): `20260801000000_baseline_033_marker.sql`.

Python FastAPI `backend/` is removed on this branch. Historical Alembic sources: git tag `archive/python-backend`. Live FastAPI/ngenfreight: **`main`**. See [`python-backend-archive.md`](python-backend-archive.md).

## Commands

```bash
# Prefer direct Postgres (never PgBouncer)
export DATABASE_DIRECT_URL=postgres://logistics:logistics@127.0.0.1:5432/logistics

cd backend-rs
cargo run -p lcm-migrate -- info
# Greenfield-safe (baseline if public.users missing, then sqlx):
cargo run -p lcm-migrate -- upgrade
# sqlx only (existing DBs):
cargo run -p lcm-migrate -- run
cargo run -p lcm-migrate -- bootstrap

# Or sqlx-cli for new revisions
cargo install sqlx-cli --no-default-features --features postgres
sqlx migrate add my_change
```

Compose/CD: `docker compose --profile migrate run --rm schema-migrate` runs `lcm-migrate upgrade` (Hub image `logistics-crm-migrate` built from `backend-rs` with `BIN=lcm-migrate`).

## Rules

1. App runtime uses `DATABASE_URL` (PgBouncer) with `statement_cache_capacity(0)` and PgBouncer `max_prepared_statements` > 0.
2. Migrations and bootstrap use `DATABASE_DIRECT_URL` only; `lcm-migrate` refuses PgBouncer URLs.
3. Every reversible change ships paired `.down.sql`.
4. No runtime DDL in Rust app code — expand/contract for zero-downtime.
5. Greenfield: `lcm-migrate upgrade` (or `RUN_MIGRATIONS=true` on crm-api, which calls bootstrap + sqlx).
6. Existing SaaS DBs: bootstrap is a no-op when `public.users` exists; never edit applied sqlx migration files (checksums).
7. New DDL only under `backend-rs/migrations/` — never revive Alembic on this branch.

## Regenerating the baseline

Requires Docker and a temporary checkout of `backend/` from tag `archive/python-backend`:

```bash
git checkout archive/python-backend -- backend
bash backend-rs/scripts/generate-baseline-schema.sh
git rm -rf backend
```

Do **not** use Alembic `upgrade head --sql` alone — offline binds turn lookup seeds into `NULL` and bootstrap fails.
