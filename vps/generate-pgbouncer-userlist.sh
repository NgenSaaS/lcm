#!/usr/bin/env sh
# Regenerate pgbouncer-userlist.txt from .env (same as deploy.sh). Run after changing POSTGRES_PASSWORD.
set -eu
DEPLOY_DIR="${DEPLOY_DIR:-$(pwd)}"
ENV_FILE="${ENV_FILE:-$DEPLOY_DIR/.env}"
OUT="$DEPLOY_DIR/pgbouncer-userlist.txt"
if [ -f "$ENV_FILE" ]; then set -a; . "$ENV_FILE"; set +a; fi
: "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD required}"
printf '"logistics" "%s"\n' "$POSTGRES_PASSWORD" >"$OUT"
chmod 600 "$OUT" 2>/dev/null || true
echo "Wrote $OUT"
