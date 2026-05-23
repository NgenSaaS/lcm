#!/usr/bin/env bash
# Shared-VPS deploy: root docker-compose.deploy.yml + vps port override.
# Run on the server from ~/logistics-crm-deploy after copying:
#   - docker-compose.deploy.yml (repo root)
#   - docker-compose.override.yml (from vps/docker-compose.override.yml)
#   - .env (from vps/.env.example)
set -euo pipefail

DEPLOY_DIR="${DEPLOY_DIR:-$HOME/logistics-crm-deploy}"
BASE_COMPOSE="${BASE_COMPOSE:-docker-compose.deploy.yml}"
OVERRIDE_COMPOSE="${OVERRIDE_COMPOSE:-docker-compose.override.yml}"
IMAGE_TAG="${1:?Usage: deploy.sh <image-tag>}"

DOCKERHUB_USER="${DOCKERHUB_USER:?Set DOCKERHUB_USER}"

cd "$DEPLOY_DIR"

export IMAGE_TAG
export DOCKERHUB_USER

echo "Deploying ${DOCKERHUB_USER}/logistics-crm-*:${IMAGE_TAG} (shared host, web on host port 8080)"

docker compose -f "$BASE_COMPOSE" -f "$OVERRIDE_COMPOSE" pull
docker compose -f "$BASE_COMPOSE" -f "$OVERRIDE_COMPOSE" up -d --remove-orphans
docker compose -f "$BASE_COMPOSE" -f "$OVERRIDE_COMPOSE" ps
