#!/usr/bin/env bash
# Nightly Postgres backup helper for Logistics CRM deploy compose.
# Usage: BACKUP_DIR=/var/backups/lcm ./scripts/backup-postgres.sh
set -euo pipefail
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
OUT_DIR=${BACKUP_DIR:-./backups}
COMPOSE_FILE=${COMPOSE_FILE:-docker-compose.deploy.yml}
mkdir -p "$OUT_DIR"
docker compose -f "$COMPOSE_FILE" exec -T postgres \
  pg_dump -U logistics -Fc logistics > "$OUT_DIR/logistics-$STAMP.dump"
find "$OUT_DIR" -name 'logistics-*.dump' -mtime +14 -delete 2>/dev/null || true
echo "Wrote $OUT_DIR/logistics-$STAMP.dump"
