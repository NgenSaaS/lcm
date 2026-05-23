# Shared VPS deploy (HRMS + Logistics CRM)

Use this folder when **HRMS (or another app) already uses ports 80 and 443**. Root deploy files are unchanged; this folder only adds a compose override and HRMS nginx snippet.

## Port layout

| Service | HRMS | Logistics CRM (this folder) |
|---------|------|-----------------------------|
| 80 / 443 | `hrms-nginx` | Not used — CRM `web` publishes host port **8080** |
| 8000 (host) | `hrms-web` (Django) | Not used — CRM `api` is internal only |
| Postgres | `hrms-db-1` | Separate CRM `postgres` container + volume |

## Files

| File | Purpose |
|------|---------|
| [`docker-compose.override.yml`](docker-compose.override.yml) | Override `web` → `127.0.0.1:8080:80` |
| [`docker-compose.yml`](docker-compose.yml) | Same override via `include` (run from repo root) |
| [`.env.example`](.env.example) | Env template with subdomain `CORS_ORIGINS` |
| [`nginx-hrms-integration.example.conf`](nginx-hrms-integration.example.conf) | Blocks for your HRMS `nginx.conf` (TSV domains) |
| [`nginx-crm-subdomain.conf.example`](nginx-crm-subdomain.conf.example) | Generic standalone vhost template |
| [`deploy.sh`](deploy.sh) | Pull/up using base + override compose |

## One-time VPS setup

```bash
mkdir -p ~/logistics-crm-deploy
cd ~/logistics-crm-deploy
```

Copy from this repository:

1. [`docker-compose.deploy.yml`](../docker-compose.deploy.yml) → `~/logistics-crm-deploy/`
2. [`vps/docker-compose.override.yml`](docker-compose.override.yml) → `~/logistics-crm-deploy/docker-compose.override.yml`
3. [`vps/.env.example`](.env.example) → `~/logistics-crm-deploy/.env` (fill secrets)

```bash
openssl rand -hex 32   # JWT_SECRET
openssl rand -hex 16   # POSTGRES_PASSWORD
```

DNS: point `ngenfreight.tsvhrms.online` to the same VPS IP as HRMS.

## Deploy

```bash
cd ~/logistics-crm-deploy
export DOCKERHUB_USER=yourdockerhub
export IMAGE_TAG=staging   # or commit SHA from CI

docker login
./deploy.sh "$IMAGE_TAG"
# or:
docker compose -f docker-compose.deploy.yml -f docker-compose.override.yml pull
docker compose -f docker-compose.deploy.yml -f docker-compose.override.yml up -d
```

Verify CRM web locally:

```bash
curl -sI http://127.0.0.1:8080/
```

## HRMS nginx (your VPS)

Your HRMS `nginx.conf` already proxies `connect.tsvhrms.online` to `upstream django { server web:8000; }` inside Docker.

**Important:** `hrms-nginx` runs **inside a container**. `proxy_pass http://127.0.0.1:8080` inside that file would point at the nginx container itself, not Logistics CRM on the host.

1. Publish CRM on host port **8080** (`8080:80` in [`docker-compose.override.yml`](docker-compose.override.yml)).
2. Add `upstream logistics_crm` + CRM `server` blocks from [`nginx-hrms-integration.example.conf`](nginx-hrms-integration.example.conf) inside your existing `http { }` block (match your SSL paths).
3. On the **hrms-nginx** service in HRMS compose, add so `host.docker.internal` resolves on Linux:

   ```yaml
   extra_hosts:
     - "host.docker.internal:host-gateway"
   ```

   Alternative upstream (no extra_hosts): `server 172.17.0.1:8080;` (Docker bridge gateway; verify with `docker exec hrms-nginx-1 wget -qO- http://172.17.0.1:8080/`).

4. TLS: reuse `/etc/letsencrypt/live/tsvhrms.online/` if the cert covers `ngenfreight.tsvhrms.online` (wildcard `*.tsvhrms.online`). Otherwise extend cert:  
   `certbot certonly --nginx -d ngenfreight.tsvhrms.online`
5. Reload: `docker exec hrms-nginx-1 nginx -t && docker exec hrms-nginx-1 nginx -s reload`

Set `CORS_ORIGINS` in CRM `.env` to the same hostname you use in `server_name`.

Browser: `https://ngenfreight.tsvhrms.online` → HRMS nginx → `host.docker.internal:8080` → CRM `web` → `/api/*` → CRM `api`.

## From repository root (dev test of shared layout)

Requires Docker Compose v2.20+ (`include`):

```bash
cp vps/.env.example vps/.env
# edit vps/.env

docker compose -f vps/docker-compose.yml --env-file vps/.env up -d
```

## Dedicated VPS (no HRMS)

Use root [`docker-compose.deploy.yml`](../docker-compose.deploy.yml) and [`.env.deploy.example`](../.env.deploy.example) with `WEB_PORT=80` — do not use this override.

## Full deployment guide

See [`docs/deployment-docker-hub-vps.md`](../docs/deployment-docker-hub-vps.md) for image build/push and troubleshooting.
