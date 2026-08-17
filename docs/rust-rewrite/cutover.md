# Rust rewrite cutover runbook

## Status: **complete** (HTTP API + leftover ports)

- Sole API runtime: Rust **crm-api** (`:8080`) + **portal-api** (`:8081`).
- FastAPI `uvicorn` removed from primary compose / deploy / CI Hub image.
- Dual-run Python upstream deleted from [`docker/nginx-rust-gateway.conf`](../../docker/nginx-rust-gateway.conf).
- Demo seed: Rust **`lcm-seed`** via compose profile `seed` (`demo-seed` service).

## Goals (met)

- SPA unchanged (`VITE_API_BASE_URL=""`, `/api/*` paths, cookies + CSRF).
- Same Postgres (baseline SQL + sqlx additive migrations via `lcm-migrate upgrade` / `RUN_MIGRATIONS`).
- Compose/nginx/Vite/CI point at Rust.
- Bulk Excel import (upload + calamine worker), Razorpay payment-links, portal invoice PDF (WeasyPrint), MFA/OIDC, accounting/Xero OAuth + settings.

## Local prod verification

```bash
docker compose -p lcm-prod -f docker-compose.prod.yml -f docker-compose.prod.local.yml up -d --build
# optional seed:
docker compose -p lcm-prod -f docker-compose.prod.yml -f docker-compose.prod.local.yml --env-file .env.prod.local --profile seed run --rm demo-seed
# force password refresh:
docker compose -p lcm-prod -f docker-compose.prod.yml -f docker-compose.prod.local.yml --env-file .env.prod.local --profile seed run --rm demo-seed /usr/local/bin/app --force
```

Smoke: `https://alpha.exphosted.com:8443/api/health` (bravo/charlie likewise).

## Remaining gaps (thin / env-dependent)

- Full accounting sync worker soak (outbox drain) and carrier OAuth depth beyond settings stubs.
- MFA secrets use AES-GCM (`enc:rs1:`); Python Fernet `enc:v1:` values need re-enroll.
- Razorpay / Xero require live credentials in env to exercise end-to-end.

## Contract / ASVS

- See [`asvs-l2-checklist.md`](./asvs-l2-checklist.md) and [`migrations.md`](./migrations.md).
- OpenAPI: `/docs` on crm-api when `ENVIRONMENT!=production`.
