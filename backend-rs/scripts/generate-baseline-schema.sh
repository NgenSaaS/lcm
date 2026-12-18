#!/usr/bin/env bash
# Regenerate backend-rs/schema/baseline_033.sql.
# Requires backend/ (checkout tag archive/python-backend -- backend) and Docker.
#   git checkout archive/python-backend -- backend
#   bash backend-rs/scripts/generate-baseline-schema.sh
#   git rm -rf backend
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
if [[ ! -d "$ROOT/backend/alembic" ]]; then
  echo "ERROR: backend/ missing. Restore from tag archive/python-backend first."
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "ERROR: Docker daemon required for a correct baseline (offline SQL is broken for lookups)."
  exit 1
fi

NET=lcm-baseline-net
PG=lcm-baseline-pg
cleanup() {
  docker rm -f "$PG" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
}
trap cleanup EXIT
cleanup
docker network create "$NET" >/dev/null
docker run -d --name "$PG" --network "$NET" \
  -e POSTGRES_USER=logistics -e POSTGRES_PASSWORD=logistics -e POSTGRES_DB=logistics \
  postgres:16-alpine >/dev/null
for _ in $(seq 1 60); do
  docker exec "$PG" pg_isready -U logistics -d logistics >/dev/null 2>&1 && break
  sleep 1
done
docker build -f "$ROOT/backend/Dockerfile.migrate" -t lcm-baseline-alembic "$ROOT/backend"
docker run --rm --network "$NET" \
  -e DATABASE_URL="postgresql+psycopg://logistics:logistics@${PG}:5432/logistics" \
  -e DATABASE_DIRECT_URL="postgresql+psycopg://logistics:logistics@${PG}:5432/logistics" \
  -e JWT_SECRET=baseline-gen-jwt-secret-at-least-32-chars!! \
  -e ENVIRONMENT=development \
  lcm-baseline-alembic
mkdir -p "$ROOT/backend-rs/schema"
docker run --rm --network "$NET" -e PGPASSWORD=logistics \
  -v "$ROOT/backend-rs/schema:/out" postgres:16-alpine \
  pg_dump -h "$PG" -U logistics -d logistics --schema-only --no-owner --no-acl \
  -f /out/baseline_033.raw.sql
docker run --rm --network "$NET" -e PGPASSWORD=logistics \
  -v "$ROOT/backend-rs/schema:/out" postgres:16-alpine \
  pg_dump -h "$PG" -U logistics -d logistics --data-only --no-owner --no-acl --column-inserts \
  -t 'lk_*' -f /out/baseline_033.data.sql
python "$ROOT/backend-rs/scripts/assemble_baseline_sql.py"
echo "OK: $ROOT/backend-rs/schema/baseline_033.sql"
