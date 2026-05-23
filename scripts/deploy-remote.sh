#!/usr/bin/env bash
# Run on the VPS (or via GitHub Actions SSH) after images are pushed.
set -euo pipefail

DEPLOY_DIR="${DEPLOY_DIR:-$HOME/logistics-crm-deploy}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.deploy.yml}"
IMAGE_TAG="${1:?Usage: deploy-remote.sh <image-tag>}"
DOCKERHUB_USER="${DOCKERHUB_USER:?Set DOCKERHUB_USER}"

cd "$DEPLOY_DIR"
export IMAGE_TAG
export DOCKERHUB_USER

echo "Deploying ${DOCKERHUB_USER}/logistics-crm-*:${IMAGE_TAG} in ${DEPLOY_DIR}"
docker compose -f "$COMPOSE_FILE" pull
docker compose -f "$COMPOSE_FILE" up -d --remove-orphans
docker compose -f "$COMPOSE_FILE" ps
