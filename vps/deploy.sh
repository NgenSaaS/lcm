#!/usr/bin/env bash
# VPS deploy: docker-compose.deploy.yml + .env (generates pgbouncer-userlist.txt automatically).
set -euo pipefail

DEPLOY_DIR="${DEPLOY_DIR:-$HOME/logistics-crm-deploy}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.deploy.yml}"
IMAGE_TAG="${1:?Usage: deploy.sh <image-tag>}"

DOCKERHUB_USER="${DOCKERHUB_USER:?Set DOCKERHUB_USER}"

cd "$DEPLOY_DIR"

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

: "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD must be set in .env}"

export IMAGE_TAG
export DOCKERHUB_USER

# PgBouncer + Postgres 16 SCRAM: userlist must hold the plain password (not the dev default "logistics").
printf '"logistics" "%s"\n' "$POSTGRES_PASSWORD" >pgbouncer-userlist.txt
chmod 600 pgbouncer-userlist.txt 2>/dev/null || true

echo "Deploying ${DOCKERHUB_USER}/logistics-crm-*:${IMAGE_TAG} (pgbouncer + WEB_PORT=${WEB_PORT:-8080})"

docker compose -f "$COMPOSE_FILE" pull
docker compose -f "$COMPOSE_FILE" up -d --remove-orphans
docker compose -f "$COMPOSE_FILE" ps
