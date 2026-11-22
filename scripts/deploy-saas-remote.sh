#!/usr/bin/env bash
# Runs on the VPS after CI scp's this file + docker-compose.deploy.yml into DEPLOY_DIR.
# Required env: DEPLOY_DIR, DOCKERHUB_USER, DOCKERHUB_TOKEN, IMAGE_TAG, SAAS_PUBLIC_URL
set -euo pipefail

: "${DEPLOY_DIR:?DEPLOY_DIR required}"
: "${DOCKERHUB_USER:?DOCKERHUB_USER required}"
: "${DOCKERHUB_TOKEN:?DOCKERHUB_TOKEN required}"
: "${IMAGE_TAG:?IMAGE_TAG required}"
: "${SAAS_PUBLIC_URL:?SAAS_PUBLIC_URL required}"

urlencode() {
  python3 -c 'import urllib.parse,sys; print(urllib.parse.quote(sys.argv[1], safe=""))' "$1"
}

mkdir -p "$DEPLOY_DIR"
# Tally agent installer folder (filled by the publish-tally-agent CI job; mounted read-only into api).
mkdir -p "$DEPLOY_DIR/tally-agent"
cd "$DEPLOY_DIR"

if [[ "$DEPLOY_DIR" == *logistics-crm-deploy* ]]; then
  echo "ERROR: VPS_DEPLOY_PATH looks like the FastAPI stack. Use logistics-crm-saas instead."
  exit 1
fi

if [[ ! -f docker-compose.deploy.yml ]]; then
  echo "ERROR: Missing $DEPLOY_DIR/docker-compose.deploy.yml (scp failed or wrong target)"
  exit 1
fi

if [[ ! -f .env ]]; then
  echo "ERROR: Missing $DEPLOY_DIR/.env - create it before first SaaS deploy (see .github/DEPLOY.md)"
  exit 1
fi

# Preserve CI-injected values before .env can overwrite them.
_ci_dockerhub_user="$DOCKERHUB_USER"
_ci_image_tag="$IMAGE_TAG"

# Normalize CRLF / UTF-8 BOM (Windows-edited .env) via temp file, then rewrite .env as LF.
env_tmp="$(mktemp)"
trap 'rm -f "$env_tmp" "${env_tmp}.vars"' EXIT
sed 's/\r$//;1s/^\xEF\xBB\xBF//' ./.env > "$env_tmp"
cp "$env_tmp" ./.env

# Only KEY=VALUE lines are sourced — bare prose (e.g. "Stripe webhook URL: …") must be
# commented with # or it becomes a shell command (exit 127: Stripe: command not found).
grep -E '^[A-Za-z_][A-Za-z0-9_]*=' "$env_tmp" > "${env_tmp}.vars" || true

set -a
# shellcheck disable=SC1091
source "${env_tmp}.vars"
set +a

: "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD missing in .env}"
: "${JWT_SECRET:?JWT_SECRET missing in .env}"
: "${REDIS_PASSWORD:?REDIS_PASSWORD missing in .env}"

# CI-exported Hub user + IMAGE_TAG (git SHA) must win over .env defaults like IMAGE_TAG=dev.
export DOCKERHUB_USER="${_ci_dockerhub_user}"
export IMAGE_TAG="${_ci_image_tag}"
export WEB_PORT=8081
export COMPOSE_PROJECT_NAME=logistics-crm-saas

# URL-encode secrets so @:#/ in passwords do not break compose connection strings.
_pw_enc="$(urlencode "$POSTGRES_PASSWORD")"
_redis_enc="$(urlencode "$REDIS_PASSWORD")"
export DATABASE_URL="postgres://logistics:${_pw_enc}@pgbouncer:5432/logistics"
export DATABASE_DIRECT_URL="postgres://logistics:${_pw_enc}@postgres:5432/logistics"
export DATABASE_READ_URL="postgres://logistics:${_pw_enc}@postgres:5432/logistics"
export REDIS_URL="redis://:${_redis_enc}@redis:6379/0"

# Stale host userlist (file or accidental directory mount) must not linger next to compose.
rm -rf pgbouncer-userlist.txt

COMPOSE=(docker compose -p logistics-crm-saas -f docker-compose.deploy.yml)

echo "$DOCKERHUB_TOKEN" | docker login -u "$DOCKERHUB_USER" --password-stdin
"${COMPOSE[@]}" pull
if ! "${COMPOSE[@]}" up -d --remove-orphans; then
  echo "compose up failed — dumping pgbouncer/api diagnostics"
  "${COMPOSE[@]}" ps -a || true
  "${COMPOSE[@]}" logs pgbouncer --tail 100 || true
  "${COMPOSE[@]}" logs api --tail 40 || true
  exit 1
fi
"${COMPOSE[@]}" ps

echo "Waiting for local health on :${WEB_PORT} ..."
ok=0
for _ in $(seq 1 24); do
  if curl -fsS --max-time 10 "http://127.0.0.1:${WEB_PORT}/api/health" >/dev/null; then
    ok=1
    break
  fi
  sleep 5
done
if [[ "$ok" != "1" ]]; then
  echo "Local /api/health failed after deploy"
  "${COMPOSE[@]}" logs api --tail 80 || true
  "${COMPOSE[@]}" logs pgbouncer --tail 80 || true
  "${COMPOSE[@]}" ps || true
  exit 1
fi

echo "Local health OK"
curl -fsS --max-time 15 "http://127.0.0.1:${WEB_PORT}/api/health"
echo

# Public routing. The shared hrms-nginx container proxies ngensaas.shop to
# logistics-crm-saas-web-1 by container name and resolves that name only when nginx starts or
# reloads. `compose up` recreates the web container with a new IP, so without a reload nginx keeps
# proxying to the old address and the site answers 502. Re-attach it to this stack's network and
# reload (configuration files are not touched; a failing `nginx -t` skips the reload).
NGINX_CONTAINER="${HRMS_NGINX_CONTAINER:-hrms-nginx-1}"
if docker inspect "$NGINX_CONTAINER" >/dev/null 2>&1; then
  docker network connect logistics-crm-saas_default "$NGINX_CONTAINER" 2>/dev/null || true
  if docker exec "$NGINX_CONTAINER" nginx -t; then
    docker exec "$NGINX_CONTAINER" nginx -s reload
    echo "Reloaded $NGINX_CONTAINER (upstream re-resolved)"
  else
    echo "WARNING: nginx -t failed in $NGINX_CONTAINER — not reloading"
  fi
else
  echo "WARNING: $NGINX_CONTAINER not found — public routing not refreshed (set HRMS_NGINX_CONTAINER)"
fi

# The deploy only counts when the public site answers (it used to report success on a 502).
echo "Public health: ${SAAS_PUBLIC_URL}/api/health"
public_ok=0
for _ in $(seq 1 12); do
  if curl -fsS --max-time 20 "${SAAS_PUBLIC_URL}/api/health" | grep -q '"status"'; then
    public_ok=1
    break
  fi
  sleep 5
done
if [[ "$public_ok" != "1" ]]; then
  echo "ERROR: ${SAAS_PUBLIC_URL}/api/health is not answering through nginx (local health is OK)"
  curl -sS --max-time 20 -o /dev/null -w "HTTP %{http_code}\n" "${SAAS_PUBLIC_URL}/api/health" || true
  docker exec "$NGINX_CONTAINER" wget -qO- --timeout=5 http://logistics-crm-saas-web-1/api/health 2>&1 | head -c 300 || true
  echo
  docker logs "$NGINX_CONTAINER" --tail 30 2>&1 || true
  exit 1
fi
curl -fsS --max-time 20 "${SAAS_PUBLIC_URL}/api/health"
echo

# Services stuck restarting (e.g. lead-ingest without its production secrets): show why.
for svc in $("${COMPOSE[@]}" ps --services --status restarting 2>/dev/null || true); do
  echo "WARNING: service '$svc' keeps restarting — last log lines:"
  "${COMPOSE[@]}" logs "$svc" --tail 15 --no-log-prefix 2>&1 | tail -15 || true
done
echo "Public ready (soft - Kafka optional on this VPS):"
curl -fsS --max-time 20 "${SAAS_PUBLIC_URL}/api/health/ready" || echo "(ready soft-fail ignored)"
echo

# Greenfield schema: baseline SQL if users missing, then sqlx (lcm-migrate upgrade).
echo "Running schema-migrate (lcm-migrate bootstrap + sqlx)…"
"${COMPOSE[@]}" pull schema-migrate
if ! "${COMPOSE[@]}" --profile migrate run --rm schema-migrate; then
  echo "ERROR: schema-migrate (lcm-migrate) failed — demo-seed needs relation users"
  "${COMPOSE[@]}" logs api --tail 40 || true
  exit 1
fi

# Platform admin + alpha/bravo/charlie bootstrap (fail deploy if seed fails).
: "${PLATFORM_ADMIN_PASSWORD:?PLATFORM_ADMIN_PASSWORD required for bootstrap}"
: "${DEMO_TENANT_ADMIN_PASSWORD:?DEMO_TENANT_ADMIN_PASSWORD required for bootstrap}"
export PLATFORM_ADMIN_PASSWORD DEMO_TENANT_ADMIN_PASSWORD
export PLATFORM_ADMIN_EMAIL="${PLATFORM_ADMIN_EMAIL:-reachpraburaj@gmail.com}"
export DEMO_PORTAL_PASSWORD="${DEMO_PORTAL_PASSWORD:?DEMO_PORTAL_PASSWORD required (no default)}"
export DEMO_STAFF_PASSWORD="${DEMO_STAFF_PASSWORD:?DEMO_STAFF_PASSWORD required (no default)}"
# Demo tenants alpha/bravo/charlie: wipe and refill CRM rows on every SaaS deploy.
export DEMO_SEED_FORCE=1
export PUBLIC_BASE_URL="$SAAS_PUBLIC_URL"
export COMPOSE_CMD="docker compose -p logistics-crm-saas -f docker-compose.deploy.yml"
bash "$DEPLOY_DIR/deploy-bootstrap-seed.sh"

echo "Deployed IMAGE_TAG=$IMAGE_TAG project=logistics-crm-saas WEB_PORT=$WEB_PORT (FastAPI :8080 untouched)"
