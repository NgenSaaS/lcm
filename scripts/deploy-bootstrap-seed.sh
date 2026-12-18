#!/usr/bin/env bash
# Pull/run demo-seed after a healthy deploy; write BOOTSTRAP_CREDENTIALS.txt (chmod 600).
# Required: DEPLOY_DIR, COMPOSE_ARGS (array via eval or plain docker compose invocation),
# PLATFORM_ADMIN_PASSWORD, DEMO_TENANT_ADMIN_PASSWORD.
# Optional: PLATFORM_ADMIN_EMAIL, DEMO_PORTAL_PASSWORD, DEMO_STAFF_PASSWORD, ROOT_DOMAIN,
# PUBLIC_BASE_URL (for summary), COMPOSE_FILE (default docker-compose.deploy.yml).
set -euo pipefail

: "${DEPLOY_DIR:?DEPLOY_DIR required}"
: "${PLATFORM_ADMIN_PASSWORD:?PLATFORM_ADMIN_PASSWORD required}"
: "${DEMO_TENANT_ADMIN_PASSWORD:?DEMO_TENANT_ADMIN_PASSWORD required}"

# Preserve caller/CI secrets before .env can blank them.
_ci_platform_email="${PLATFORM_ADMIN_EMAIL:-reachpraburaj@gmail.com}"
_ci_platform_pw="$PLATFORM_ADMIN_PASSWORD"
_ci_demo_admin_pw="$DEMO_TENANT_ADMIN_PASSWORD"
_ci_portal_pw="${DEMO_PORTAL_PASSWORD:?DEMO_PORTAL_PASSWORD required (no default — see SECURITY C3)}"
_ci_staff_pw="${DEMO_STAFF_PASSWORD:?DEMO_STAFF_PASSWORD required (no default — see SECURITY C3)}"
_ci_seed_force="${DEMO_SEED_FORCE:-0}"

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.deploy.yml}"
cd "$DEPLOY_DIR"

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  # Only KEY=VALUE — ignore uncommented prose that would execute as commands.
  # shellcheck disable=SC1090
  source <(grep -E '^[A-Za-z_][A-Za-z0-9_]*=' ./.env | sed 's/\r$//')
  set +a
fi

export PLATFORM_ADMIN_EMAIL="$_ci_platform_email"
export PLATFORM_ADMIN_PASSWORD="$_ci_platform_pw"
export DEMO_TENANT_ADMIN_PASSWORD="$_ci_demo_admin_pw"
export DEMO_PORTAL_PASSWORD="$_ci_portal_pw"
export DEMO_STAFF_PASSWORD="$_ci_staff_pw"
export DEMO_SEED_FORCE="$_ci_seed_force"

# Prefer caller-provided COMPOSE_CMD; else project-aware default.
if [[ -n "${COMPOSE_CMD:-}" ]]; then
  # shellcheck disable=SC2206
  COMPOSE=( $COMPOSE_CMD )
elif [[ -n "${COMPOSE_PROJECT_NAME:-}" ]]; then
  COMPOSE=(docker compose -p "$COMPOSE_PROJECT_NAME" -f "$COMPOSE_FILE")
else
  COMPOSE=(docker compose -f "$COMPOSE_FILE")
fi

echo "Pulling seed image…"
"${COMPOSE[@]}" pull demo-seed

seed_log="$(mktemp)"
trap 'rm -f "$seed_log"' EXIT

echo "Running demo-seed (profile seed, DEMO_SEED_FORCE=${DEMO_SEED_FORCE})…"
# Seed output goes to a private temp file only — never to CI logs.
if ! "${COMPOSE[@]}" --profile seed run --rm -e DEMO_SEED_FORCE="${DEMO_SEED_FORCE}" demo-seed >"$seed_log" 2>&1; then
  echo "ERROR: demo-seed failed (last lines, credentials redacted):"
  tail -n 40 "$seed_log" | sed -E 's/(password[^=]*=).*/\1<redacted>/I'
  exit 1
fi

creds_file="$DEPLOY_DIR/BOOTSTRAP_CREDENTIALS.txt"
{
  echo "# Generated $(date -u +%Y-%m-%dT%H:%M:%SZ) IMAGE_TAG=${IMAGE_TAG:-unknown}"
  echo "# chmod 600 — do not commit. Passwords from Environment secrets (stable across deploys)."
  echo
  if [[ -n "${PUBLIC_BASE_URL:-}" ]]; then
    echo "public_base_url=${PUBLIC_BASE_URL}"
  fi
  if [[ -n "${ROOT_DOMAIN:-}" ]]; then
    echo "root_domain=${ROOT_DOMAIN}"
  fi
  sed -n '/---BOOTSTRAP_CREDENTIALS_BEGIN---/,/---BOOTSTRAP_CREDENTIALS_END---/p' "$seed_log"
} >"$creds_file"
chmod 600 "$creds_file"

echo
echo "=== Bootstrap summary (passwords omitted — see $creds_file on VPS) ==="
grep -E '^(platform_url|platform_email|tenant_.*_url|tenant_.*_admin_email|tenant_.*_portal_email|public_base_url|root_domain)=' "$creds_file" || true
echo "Full credentials: cat $creds_file"
echo "=== end bootstrap summary ==="
