# Python `backend/` archive (this branch)

On `feature/rust-backend-rewrite`, the live CRM API is Rust (`backend-rs`). Greenfield schema bootstrap is **sqlx** via `lcm-migrate bootstrap` + `backend-rs/schema/baseline_033.sql`, not Alembic.

## Ownership

| Line | Source of truth |
|------|-----------------|
| SaaS / this branch | `backend-rs` (crm-api, portal-api, lcm-migrate, lcm-seed) |
| FastAPI / ngenfreight | **`main`** branch `backend/` and Hub images tagged `:staging` / from `main` CD |
| Historical Alembic 001–head | Git tag `archive/python-backend` (created before deleting `backend/` on this branch) |

Do **not** rebuild ngenfreight from this branch after `backend/` is removed. Use `main` or the archive tag.

Existing SaaS databases already have the Alembic-era schema; bootstrap is a no-op when `public.users` exists.
