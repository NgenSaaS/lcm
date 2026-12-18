# Shared VPS deploy (HRMS + Logistics CRM)

## Why deploy failed before (real causes)

1. **PgBouncer + Postgres 16** — The `edoburu/pgbouncer` image defaults to `md5` client auth. Postgres 16 uses **SCRAM**. Without `AUTH_TYPE: scram-sha-256` and a correct `pgbouncer-userlist.txt`, the API logs `wrong password type`.

2. **Stale userlist** — Dev `docker/pgbouncer/userlist.txt` is `"logistics" "logistics"`. On the VPS, `POSTGRES_PASSWORD` in `.env` is different. The userlist **must** be regenerated from `.env` (handled by `deploy.sh`).

3. **Old `docker-compose.deploy.yml` on the server** — A copy from May 22 may lack `AUTH_TYPE`, the userlist volume, and `WEB_PORT` default `8080`. Replace with the current file from the repo.

4. **Port 80 conflict** — Default `WEB_PORT=80` clashes with `hrms-nginx`. Current deploy defaults to **8080**.

Removing PgBouncer was a shortcut; the fix is **correct PgBouncer config + generated userlist**.

## SaaS hostname (`ngensaas.shop`) — parallel Rust stack

GitHub Actions deploys **every push** to `feature/rust-backend-rewrite` to a **new** Hostinger Compose project (environment **`saas`**). The legacy FastAPI stack stays on **:8080**. See [`.github/DEPLOY.md`](../.github/DEPLOY.md).

| Stack | Path / project | Port | Notes |
|-------|----------------|------|--------|
| FastAPI (keep) | `~/logistics-crm-deploy` | **8080** | Public host `ngenfreight.ngensaas.shop` |
| Rust SaaS (new) | `~/logistics-crm-saas` (`logistics-crm-saas`) | **8081** | Apex `ngensaas.shop` + tenant slugs |
| HRMS | django `web:8000` | via nginx | `app.ngensaas.shop`, `connect.ngensaas.shop` |

| Host | App |
|------|-----|
| `ngensaas.shop` | Rust marketing + platform (`ROOT_DOMAIN`) |
| `{slug}.ngensaas.shop` except reserved | Rust tenant CRM |
| `app.ngensaas.shop`, `connect.ngensaas.shop` | HRMS |
| `ngenfreight.ngensaas.shop` | FastAPI LCM |

Reserved slugs (do **not** seed as tenants): `app`, `connect`, `ngenfreight`, `www`.

| Check | Value |
|-------|--------|
| Public URL | `https://ngensaas.shop` (platform apex) |
| Demo tenants | `https://{alpha,bravo,charlie}.ngensaas.shop` |
| CRM host port | `WEB_PORT=8081` (CI forces this; local curls) |
| CORS (SaaS `.env` only) | `CORS_ORIGINS=https://ngensaas.shop,http://ngensaas.shop` |
| FastAPI CORS | `~/logistics-crm-deploy/.env` must allow `https://ngenfreight.ngensaas.shop` |
| Tenancy apex | `ROOT_DOMAIN=ngensaas.shop` |
| Bootstrap file | `~/logistics-crm-saas/BOOTSTRAP_CREDENTIALS.txt` (`chmod 600`, written by CD) |
| Cookies / proxy | `AUTH_COOKIE_SECURE=true`, `TRUST_FORWARDED_FOR=true` |
| Nginx | [`nginx.conf`](nginx.conf) — exact hosts before `*.ngensaas.shop` |
| GitHub `VPS_DEPLOY_PATH` | Must be `…/logistics-crm-saas` (CI errors if path contains `logistics-crm-deploy`) |

**VPS (not git):** edit `~/logistics-crm-saas/.env` — keep passwords; set `ROOT_DOMAIN=ngensaas.shop` and `CORS_ORIGINS=https://ngensaas.shop,http://ngensaas.shop`. Do not set `VITE_*` there. Sync `/home/hrms/nginx.conf` from [`nginx.conf`](nginx.conf) and reload `hrms-nginx`.

```bash
mkdir -p ~/logistics-crm-saas
# copy docker-compose.deploy.yml + .env with WEB_PORT=8081 and fresh secrets
```

Smoke after deploy:

```bash
curl -fsS http://127.0.0.1:8081/api/health
curl -fsS https://ngensaas.shop/api/health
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

Checked-in full template (HRMS + FastAPI + Rust SaaS): [`nginx.conf`](nginx.conf) — keep `/home/hrms/nginx.conf` in sync with this file.

- Legacy FastAPI-only example: [`nginx-hrms-integration.example.conf`](nginx-hrms-integration.example.conf)
- SaaS-only snippet: [`nginx-saas.tsvhrms.online.example.conf`](nginx-saas.tsvhrms.online.example.conf)

### DNS + nginx (`ROOT_DOMAIN=ngensaas.shop`)

Seed creates tenants in the DB; the browser still needs public hostnames that hit the right stack and keep the real `Host` header (API derives slug from `Host`).

1. **DNS (Cloudflare)**
   - `ngensaas.shop` → VPS (apex / platform).
   - `*.ngensaas.shop` → **same IP** (covers tenants **and** `app` / `connect` / `ngenfreight`).
   - Keep the wildcard **grey-cloud (DNS only)** unless you have a matching Advanced Certificate; origin Let’s Encrypt for `ngensaas.shop` + `*.ngensaas.shop`.

2. **HRMS nginx**
   - Exact `server_name`s first: `app`+`connect` → django; `ngenfreight` → FastAPI.
   - Then `ngensaas.shop *.ngensaas.shop` → `logistics-crm-saas-web-1:80`.
   - Attach nginx: `docker network connect logistics-crm-saas_default <nginx-container>`.
   - Keep `proxy_set_header Host $host;` (do not rewrite to apex).

3. **TLS**
   - Wildcard `*.ngensaas.shop` + apex (covers every one-label host in the table).
   - Point `ssl_certificate` / `ssl_certificate_key` at that cert.

Without the exact-host blocks, `*.ngensaas.shop` would send HRMS and FastAPI traffic to Rust SaaS.

### Apply / reload SaaS routing

```bash
# Confirm SaaS proxies to logistics_crm_saas (not Django)
grep -n -A20 'logistics_crm_saas\|ngensaas.shop' /home/hrms/nginx.conf

# Option A: nginx must resolve the SaaS web container
docker network connect logistics-crm-saas_default hrms-nginx-1 2>/dev/null || true
docker exec hrms-nginx-1 wget -qO- http://logistics-crm-saas-web-1/api/health

docker exec hrms-nginx-1 nginx -t && docker exec hrms-nginx-1 nginx -s reload
```

### Verify tenant hostnames

```bash
dig +short ngensaas.shop
dig +short alpha.ngensaas.shop   # must match apex IP
dig +short bravo.ngensaas.shop
dig +short charlie.ngensaas.shop

curl -fsS --connect-timeout 5 https://ngensaas.shop/api/health
curl -fsS --connect-timeout 5 https://alpha.ngensaas.shop/api/health   # CRM health, not Django
curl -fsS http://127.0.0.1:8081/api/health   # local SaaS stack on VPS
# Browser: https://alpha.ngensaas.shop/login  → admin@alpha.demo
# Browser: https://ngensaas.shop/login       → platform admin → /platform
# Browser: https://app.ngensaas.shop         → HRMS
# Browser: https://ngenfreight.ngensaas.shop → FastAPI LCM
```

### Tenant connection timeout (`alpha` / `bravo` / `charlie`)

Browser **“connection timed out”** is not an SSL cipher mismatch and is not fixed by a web UI deploy. TCP never completed — check DNS / Cloudflare / firewall / nginx.

| Symptom | Likely cause |
|---------|----------------|
| `dig` empty or different IP than apex | Missing/wrong `*.ngensaas.shop` DNS |
| Apex OK, tenants timeout | Wildcard grey-cloud flipped to orange, or Advanced Cert missing |
| `--resolve` to VPS IP also times out | Host firewall / nothing on :443 / nginx down |
| Connects but 502 | Wrong upstream (must be `logistics-crm-saas-web-1`, not FastAPI :8080) |

**Cloudflare:** keep `*.ngensaas.shop` **DNS only (grey cloud)** unless you have an Advanced Certificate that covers it. Apex `ngensaas.shop` may stay orange.

```bash
# Bypass CF hostname: hit origin by IP (replace VPS_IP)
curl -vk --connect-timeout 5 --resolve alpha.ngensaas.shop:443:VPS_IP \
  https://alpha.ngensaas.shop/api/health

grep -n 'ngensaas.shop\|logistics_crm_saas' /home/hrms/nginx.conf
docker ps --filter name=logistics-crm-saas
docker network connect logistics-crm-saas_default hrms-nginx-1 2>/dev/null || true
ss -lntp | grep -E ':443|:80'
```

Do **not** add tenant CRM hosts to Django `ALLOWED_HOSTS`. Do add `app.ngensaas.shop` and `connect.ngensaas.shop` there (HRMS).

## Post-deploy bootstrap

Every green SaaS/staging/production CD run:

1. Health OK on local `WEB_PORT`.
2. `docker compose --profile migrate run --rm schema-migrate` (`lcm-migrate upgrade` — baseline SQL if needed, then sqlx).
3. `docker compose --profile seed run --rm demo-seed` (`logistics-crm-seed` image).
4. Writes `$DEPLOY_DIR/BOOTSTRAP_CREDENTIALS.txt` (`chmod 600`).
5. Actions job summary lists URLs + emails (passwords only on the VPS).

```bash
cat ~/logistics-crm-saas/BOOTSTRAP_CREDENTIALS.txt
```

Required GitHub Environment secrets: `PLATFORM_ADMIN_PASSWORD`, `DEMO_TENANT_ADMIN_PASSWORD` (plus optional email/portal/staff). See [`.github/DEPLOY.md`](../.github/DEPLOY.md).
