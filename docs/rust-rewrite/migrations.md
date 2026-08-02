# sqlx migrate — Alembic equivalent

## Ownership

| Era | Tool |
|-----|------|
| Through `033_carrier_intel` | Alembic (Python) — frozen |
| After baseline marker | **sqlx migrate** only |

Marker migration: `20260801000000_baseline_033_marker.sql`.

## Commands

```bash
# Prefer direct Postgres (never PgBouncer)
export DATABASE_DIRECT_URL=postgres://logistics:logistics@127.0.0.1:5432/logistics

cd backend-rs
cargo run -p lcm-migrate -- info
cargo run -p lcm-migrate -- run

# Or sqlx-cli
cargo install sqlx-cli --no-default-features --features postgres
sqlx migrate add my_change
sqlx migrate run --database-url "$DATABASE_DIRECT_URL"
```

## Rules

1. App runtime uses `DATABASE_URL` (PgBouncer) with `statement_cache_capacity(0)` and PgBouncer `max_prepared_statements` > 0.
2. Migrations use `DATABASE_DIRECT_URL` only; `lcm-migrate` refuses PgBouncer URLs.
3. Every reversible change ships paired `.down.sql`.
4. No runtime DDL in Rust app code — expand/contract for zero-downtime.
5. Greenfield: restore Alembic schema (or pg_dump) then `lcm-migrate run` for additive sqlx revisions.

## CI

`.github/workflows/rust-backend.yml` runs `lcm-migrate` against ephemeral Postgres.
