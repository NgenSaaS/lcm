#!/usr/bin/env bash
# k6 load profile via docker-compose.security.yml (industry-standard HTTP load).
# Staging / local prod-posture only — see docs/security-roe-load-pen.md.
#
# Usage:
#   LOAD_EMAIL=... LOAD_PASSWORD=... ./scripts/k6-security-load.sh
#   K6_SCRIPT=k6/average.js LOAD_EMAIL=... LOAD_PASSWORD=... ./scripts/k6-security-load.sh
#   K6_SCRIPT=k6/login_429.js LOAD_EMAIL=... LOAD_PASSWORD=... ./scripts/k6-security-load.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

: "${LOAD_EMAIL:?Set LOAD_EMAIL}"
: "${LOAD_PASSWORD:?Set LOAD_PASSWORD}"
export BASE_URL="${BASE_URL:-http://web}"
export K6_SCRIPT="${K6_SCRIPT:-k6/smoke.js}"
export TENANT_SLUG="${TENANT_SLUG:-}"

mkdir -p load-test-reports

echo "k6 → BASE_URL=${BASE_URL} script=${K6_SCRIPT}"
docker compose -f docker-compose.security.yml --profile load run --rm \
  -e BASE_URL -e LOAD_EMAIL -e LOAD_PASSWORD -e TENANT_SLUG -e K6_SCRIPT \
  k6

echo "Summary JSON under load-test-reports/. Update docs/load-pen-go-no-go.md and scan-load-summary."
