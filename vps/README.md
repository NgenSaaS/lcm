# Shared VPS deploy (HRMS + Logistics CRM)

## Why deploy failed before (real causes)

1. **PgBouncer + Postgres 16** — The `edoburu/pgbouncer` image defaults to `md5` client auth. Postgres 16 uses **SCRAM**. Without `AUTH_TYPE: scram-sha-256` and a correct `pgbouncer-userlist.txt`, the API logs `wrong password type`.

2. **Stale userlist** — Dev `docker/pgbouncer/userlist.txt` is `"logistics" "logistics"`. On the VPS, `POSTGRES_PASSWORD` in `.env` is different. The userlist **must** be regenerated from `.env` (handled by `deploy.sh`).

3. **Old `docker-compose.deploy.yml` on the server** — A copy from May 22 may lack `AUTH_TYPE`, the userlist volume, and `WEB_PORT` default `8080`. Replace with the current file from the repo.

4. **Port 80 conflict** — Default `WEB_PORT=80` clashes with `hrms-nginx`. Current deploy defaults to **8080**.

Removing PgBouncer was a shortcut; the fix is **correct PgBouncer config + generated userlist**.

## Files on the VPS

| File | Required |
|------|----------|
| `docker-compose.deploy.yml` | Yes (current from repo) |
| `.env` | Yes |
| `deploy.sh` | Recommended (generates userlist, pull, up) |
| `docker-compose.override.yml` | **No** (only if stuck on ancient deploy yml) |
| `pgbouncer-userlist.txt` | Auto-created by `deploy.sh` |

## Deploy

```bash
cd ~/logistics-crm-deploy
chmod +x deploy.sh
export DOCKERHUB_USER=praburaj0605
./deploy.sh staging
```

Or manually:

```bash
source .env
printf '"logistics" "%s"\n' "$POSTGRES_PASSWORD" > pgbouncer-userlist.txt
docker compose -f docker-compose.deploy.yml pull
docker compose -f docker-compose.deploy.yml up -d
```

Verify PgBouncer:

```bash
docker compose -f docker-compose.deploy.yml logs pgbouncer --tail 20
curl -sS http://127.0.0.1:8080/api/health
```

## HRMS nginx

[`nginx-hrms-integration.example.conf`](nginx-hrms-integration.example.conf) — proxy to host `8080`.
