# Shared VPS deploy (HRMS + Logistics CRM)

## Why deploy failed before (real causes)

1. **PgBouncer + Postgres 16** — The `edoburu/pgbouncer` image defaults to `md5` client auth. Postgres 16 uses **SCRAM**. Without `AUTH_TYPE: scram-sha-256` and a correct `pgbouncer-userlist.txt`, the API logs `wrong password type`.

2. **Stale userlist** — Dev `docker/pgbouncer/userlist.txt` is `"logistics" "logistics"`. On the VPS, `POSTGRES_PASSWORD` in `.env` is different. The userlist **must** be regenerated from `.env` (handled by `deploy.sh`).

3. **Old `docker-compose.deploy.yml` on the server** — A copy from May 22 may lack `AUTH_TYPE`, the userlist volume, and `WEB_PORT` default `8080`. Replace with the current file from the repo.

4. **Port 80 conflict** — Default `WEB_PORT=80` clashes with `hrms-nginx`. Current deploy defaults to **8080**.

Removing PgBouncer was a shortcut; the fix is **correct PgBouncer config + generated userlist**.

## SaaS hostname (`saas.tsvhrms.online`) — parallel Rust stack

GitHub Actions deploys **every push** to `feature/rust-backend-rewrite` to a **new** Hostinger Compose project (environment **`saas`**). The legacy FastAPI stack stays on **:8080**. See [`.github/DEPLOY.md`](../.github/DEPLOY.md).

| Stack | Path / project | Port | Notes |
|-------|----------------|------|--------|
| FastAPI (keep) | `~/logistics-crm-deploy` | **8080** | Do not pull/up from SaaS CD |
| Rust SaaS (new) | `~/logistics-crm-saas` (`logistics-crm-saas`) | **8081** | Built images `:sha` + `:saas` |

| Check | Value |
|-------|--------|
| Public URL | `https://saas.tsvhrms.online` (platform apex) |
| Demo tenants | `https://{alpha,bravo,charlie}.saas.tsvhrms.online` |
| CRM host port | `WEB_PORT=8081` (CI forces this; local curls) |
| CORS | `CORS_ORIGINS=https://saas.tsvhrms.online,http://saas.tsvhrms.online` (never glue keys like `defaultCORS_ORIGINS`) |
| Tenancy apex | `ROOT_DOMAIN=saas.tsvhrms.online` (apex host string — not the parent `tsvhrms.online`) |
| Bootstrap file | `~/logistics-crm-saas/BOOTSTRAP_CREDENTIALS.txt` (`chmod 600`, written by CD) |
| Cookies / proxy | `AUTH_COOKIE_SECURE=true`, `TRUST_FORWARDED_FOR=true` |
| Nginx | [`nginx.conf`](nginx.conf) / [`nginx-saas.tsvhrms.online.example.conf`](nginx-saas.tsvhrms.online.example.conf) → `logistics-crm-saas-web-1:80` |
| GitHub `VPS_DEPLOY_PATH` | Must be `…/logistics-crm-saas` (CI errors if path contains `logistics-crm-deploy`) |

```bash
mkdir -p ~/logistics-crm-saas
# copy docker-compose.deploy.yml + .env with WEB_PORT=8081 and fresh secrets
```

Smoke after deploy:

```bash
curl -fsS http://127.0.0.1:8081/api/health
curl -fsS https://saas.tsvhrms.online/api/health
# FastAPI still:
curl -fsS http://127.0.0.1:8080/api/health || true
```

## Files on the VPS

| File | Required |
|------|----------|
| `docker-compose.deploy.yml` | Yes (current from repo) |
| `.env` | Yes |
| `deploy.sh` | Recommended (generates userlist, pull, up) |
| `docker-compose.override.yml` | **No** (only if stuck on ancient deploy yml) |
| `pgbouncer-userlist.txt` | Auto-created by `deploy.sh` / CI |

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

Checked-in full template (connect + ngenfreight + **saas**): [`nginx.conf`](nginx.conf) — keep `/home/hrms/nginx.conf` in sync with this file.

- Legacy example: [`nginx-hrms-integration.example.conf`](nginx-hrms-integration.example.conf) (`ngenfreight.tsvhrms.online`)
- SaaS example: [`nginx-saas.tsvhrms.online.example.conf`](nginx-saas.tsvhrms.online.example.conf)

### DNS + nginx for alpha / bravo / charlie (`ROOT_DOMAIN=saas.tsvhrms.online`)

Seed creates tenants in the DB; the browser still needs public hostnames that hit the same CRM and keep the real `Host` header (API derives slug from `Host`).

1. **DNS (Cloudflare)**
   - `saas.tsvhrms.online` → VPS (apex / platform).
   - `*.saas.tsvhrms.online` → **same origin** as apex (covers `alpha` / `bravo` / `charlie`).
   - Match proxy mode carefully: Universal SSL covers `*.tsvhrms.online` (so apex `saas…` works orange-clouded) but **not** `*.saas.tsvhrms.online`. For tenant hosts either grey-cloud the wildcard (browser uses origin LE cert) or order a Cloudflare Advanced Certificate for `*.saas.tsvhrms.online`.

2. **HRMS nginx (Option A)**
   - `server_name saas.tsvhrms.online *.saas.tsvhrms.online;` (or explicit tenant names).
   - Upstream: `logistics-crm-saas-web-1:80` on Docker network `logistics-crm-saas_default`.
   - Attach nginx: `docker network connect logistics-crm-saas_default <nginx-container>`.
   - Keep `proxy_set_header Host $host;` (do not rewrite to apex).

3. **TLS**
   - Wildcard `*.saas.tsvhrms.online` + apex, or SANs for apex + the three demo hosts.
   - Point `ssl_certificate` / `ssl_certificate_key` at that cert.

Without the above, seed still works but only apex platform login works in the browser.

### Apply / reload SaaS routing

```bash
# Confirm SaaS proxies to logistics_crm_saas (not Django)
grep -n -A20 'logistics_crm_saas\|saas.tsvhrms' /home/hrms/nginx.conf

# Option A: nginx must resolve the SaaS web container
docker network connect logistics-crm-saas_default hrms-nginx-1 2>/dev/null || true
docker exec hrms-nginx-1 wget -qO- http://logistics-crm-saas-web-1/api/health

docker exec hrms-nginx-1 nginx -t && docker exec hrms-nginx-1 nginx -s reload
```

### Verify tenant hostnames

```bash
dig +short saas.tsvhrms.online
dig +short alpha.saas.tsvhrms.online   # must match apex IP
dig +short bravo.saas.tsvhrms.online
dig +short charlie.saas.tsvhrms.online

curl -fsS --connect-timeout 5 https://saas.tsvhrms.online/api/health
curl -fsS --connect-timeout 5 https://alpha.saas.tsvhrms.online/api/health   # CRM health, not Django
curl -fsS http://127.0.0.1:8081/api/health   # local SaaS stack on VPS
# Browser: https://alpha.saas.tsvhrms.online/login  → admin@alpha.demo
# Browser: https://saas.tsvhrms.online/login       → platform admin → /platform
```

### Tenant connection timeout (`alpha` / `bravo` / `charlie`)

Browser **“connection timed out”** is not an SSL cipher mismatch and is not fixed by a web UI deploy. TCP never completed — check DNS / Cloudflare / firewall / nginx.

| Symptom | Likely cause |
|---------|----------------|
| `dig` empty or different IP than apex | Missing/wrong `*.saas.tsvhrms.online` DNS |
| Apex OK, tenants timeout | Wildcard grey-cloud flipped to orange, or Advanced Cert missing |
| `--resolve` to VPS IP also times out | Host firewall / nothing on :443 / nginx down |
| Connects but 502 | Wrong upstream (must be `logistics-crm-saas-web-1`, not FastAPI :8080) |

**Cloudflare:** keep `*.saas.tsvhrms.online` **DNS only (grey cloud)** unless you have an Advanced Certificate for that multi-level wildcard (Universal SSL does **not** cover it). Apex `saas.tsvhrms.online` may stay orange.

```bash
# Bypass CF hostname: hit origin by IP (replace VPS_IP)
curl -vk --connect-timeout 5 --resolve alpha.saas.tsvhrms.online:443:VPS_IP \
  https://alpha.saas.tsvhrms.online/api/health

grep -n 'saas.tsvhrms\|logistics_crm_saas' /home/hrms/nginx.conf
docker ps --filter name=logistics-crm-saas
docker network connect logistics-crm-saas_default hrms-nginx-1 2>/dev/null || true
ss -lntp | grep -E ':443|:80'
```

Do **not** add `saas.tsvhrms.online` (or tenant hosts) to Django `ALLOWED_HOSTS` — that only hides wrong routing.

## Post-deploy bootstrap

Every green SaaS/staging/production CD run:

1. Health OK on local `WEB_PORT`.
2. `docker compose --profile migrate run --rm schema-migrate` (Alembic 001–033 — creates `users` / `tenants`).
3. `docker compose --profile seed run --rm demo-seed` (`logistics-crm-seed` image).
4. Writes `$DEPLOY_DIR/BOOTSTRAP_CREDENTIALS.txt` (`chmod 600`).
5. Actions job summary lists URLs + emails (passwords only on the VPS).

```bash
cat ~/logistics-crm-saas/BOOTSTRAP_CREDENTIALS.txt
```

Required GitHub Environment secrets: `PLATFORM_ADMIN_PASSWORD`, `DEMO_TENANT_ADMIN_PASSWORD` (plus optional email/portal/staff). See [`.github/DEPLOY.md`](../.github/DEPLOY.md).
