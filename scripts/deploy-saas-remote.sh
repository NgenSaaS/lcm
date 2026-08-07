#!/usr/bin/env bash
# Runs on the VPS after CI scp's this file + docker-compose.deploy.yml.
# Required env: DEPLOY_DIR, DOCKERHUB_USER, DOCKERHUB_TOKEN, IMAGE_TAG, SAAS_PUBLIC_URL
set -euo pipefail

: "${DEPLOY_DIR:?DEPLOY_DIR required}"
: "${DOCKERHUB_USER:?DOCKERHUB_USER required}"
: "${DOCKERHUB_TOKEN:?DOCKERHUB_TOKEN required}"
: "${IMAGE_TAG:?IMAGE_TAG required}"
: "${SAAS_PUBLIC_URL:?SAAS_PUBLIC_URL required}"

mkdir -p "$DEPLOY_DIR"
cd "$DEPLOY_DIR"

if [[ "$DEPLOY_DIR" == *logistics-crm-deploy* ]]; then
  echo "ERROR: VPS_DEPLOY_PATH looks like the FastAPI stack. Use logistics-crm-saas instead."
  exit 1
fi

if [[ ! -f .env ]]; then
  echo "ERROR: Missing $DEPLOY_DIR/.env - create it before first SaaS deploy (see .github/DEPLOY.md)"
  exit 1
fi

set -a
# shellcheck disable=SC1091
source ./.env
set +a

export IMAGE_TAG
export WEB_PORT=8081
export COMPOSE_PROJECT_NAME=logistics-crm-saas

echo "\"logistics\" \"${POSTGRES_PASSWORD}\"" > pgbouncer-userlist.txt
chmod 600 pgbouncer-userlist.txt

echo "$DOCKERHUB_TOKEN" | docker login -u "$DOCKERHUB_USER" --password-stdin
docker compose -p logistics-crm-saas -f docker-compose.deploy.yml pull
docker compose -p logistics-crm-saas -f docker-compose.deploy.yml up -d --remove-orphans
docker compose -p logistics-crm-saas -f docker-compose.deploy.yml ps

echo "Waiting for local health on :${WEB_PORT} ..."
ok=0
for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do
  if curl -fsS --max-time 10 "http://127.0.0.1:${WEB_PORT}/api/health" >/dev/null; then
    ok=1
    break
  fi
  sleep 5
done
if [[ "$ok" != "1" ]]; then
  echo "Local /api/health failed after deploy"
  docker compose -p logistics-crm-saas -f docker-compose.deploy.yml logs api --tail 80 || true
  exit 1
fi

echo "Local health OK"
curl -fsS --max-time 15 "http://127.0.0.1:${WEB_PORT}/api/health"
echo
echo "Public smoke: ${SAAS_PUBLIC_URL}/api/health"
curl -fsS --max-time 20 "${SAAS_PUBLIC_URL}/api/health"
echo
echo "Public ready (soft - Kafka optional on this VPS):"
curl -fsS --max-time 20 "${SAAS_PUBLIC_URL}/api/health/ready" || echo "(ready soft-fail ignored)"
echo
echo "Deployed IMAGE_TAG=$IMAGE_TAG project=logistics-crm-saas WEB_PORT=$WEB_PORT (FastAPI :8080 untouched)"
