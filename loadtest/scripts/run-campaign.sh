#!/usr/bin/env bash
# Orchestrate k6 profiles. Writes to LOADTEST_REPORTS_DIR (default D:/E2E-Reports/loadtest).
# Usage: ./scripts/run-campaign.sh smoke|multi|all-multi-quick|all-multi|...
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PROFILE="${1:-smoke}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
REPORTS_ROOT="${LOADTEST_REPORTS_DIR:-D:/E2E-Reports/loadtest}"
OUT_DIR="${REPORTS_ROOT}/${STAMP}"
mkdir -p "$OUT_DIR"

: "${BASE_URL:=https://alpha.exphosted.com:8443}"
: "${LOAD_EMAIL:=admin@alpha.demo}"
: "${ROOT_DOMAIN:=exphosted.com}"
: "${WEB_HTTPS_PORT:=8443}"
: "${TENANTS:=alpha,bravo,charlie}"

export LOADTEST_STAMP="$STAMP"
export LOADTEST_OUT_DIR="$OUT_DIR"

echo "Artifacts → $OUT_DIR"

health_gate() {
  local url="${BASE_URL%/}/api/health/ready"
  echo "Health gate: $url"
  curl -skS --max-time 30 "$url" || echo "WARN: health/ready failed"
}

run_one() {
  local name="$1"
  local script="$2"
  shift 2
  echo "=== k6 $name ($script) ==="
  # shellcheck disable=SC2086
  k6 run --insecure-skip-tls-verify \
    -e "BASE_URL=${BASE_URL}" \
    -e "LOAD_EMAIL=${LOAD_EMAIL}" \
    -e "LOAD_PASSWORD=${LOAD_PASSWORD:-}" \
    -e "TENANT_SLUG=${TENANT_SLUG:-}" \
    -e "TENANTS=${TENANTS}" \
    -e "ROOT_DOMAIN=${ROOT_DOMAIN}" \
    -e "WEB_HTTPS_PORT=${WEB_HTTPS_PORT}" \
    -e "DEMO_STAFF_PASSWORD=${DEMO_STAFF_PASSWORD:-}" \
    -e "DEMO_TENANT_ADMIN_PASSWORD=${DEMO_TENANT_ADMIN_PASSWORD:-}" \
    -e "DEMO_PORTAL_PASSWORD=${DEMO_PORTAL_PASSWORD:-}" \
    -e "CREATE_ENQUIRY=${CREATE_ENQUIRY:-}" \
    -e "SOAK_DURATION=${SOAK_DURATION:-}" \
    -e "STAFF_PERSONA=${STAFF_PERSONA:-}" \
    -e "STAFF_VUS_PER_TENANT=${STAFF_VUS_PER_TENANT:-}" \
    -e "PORTAL_VUS_PER_TENANT=${PORTAL_VUS_PER_TENANT:-}" \
    "$@" \
    --summary-export "${OUT_DIR}/${name}-summary.json" \
    "$script" | tee "${OUT_DIR}/${name}.log" || echo "WARN: $name exited non-zero"
}

health_gate

case "$PROFILE" in
  smoke|average|peak|spike|soak|stress|mixed|login_429)
    run_one "$PROFILE" "k6/${PROFILE}.js"
    ;;
  multi)
    run_one multi_tenant_concurrent k6/multi_tenant_concurrent.js -e MULTI_PROFILE=default
    ;;
  multi_smoke)
    run_one multi_smoke k6/multi_tenant_concurrent.js -e MULTI_PROFILE=smoke
    ;;
  multi_average)
    run_one multi_average k6/multi_tenant_concurrent.js -e MULTI_PROFILE=average
    ;;
  multi_peak)
    run_one multi_peak k6/multi_tenant_concurrent.js -e MULTI_PROFILE=peak
    ;;
  multi_spike)
    run_one multi_spike k6/multi_tenant_concurrent.js -e MULTI_PROFILE=spike
    ;;
  multi_soak)
    : "${SOAK_DURATION:=30m}"
    run_one multi_soak k6/multi_tenant_concurrent.js -e MULTI_PROFILE=soak
    ;;
  portal_burst)
    run_one portal_burst k6/portal_burst.js
    ;;
  all-quick)
    for p in smoke average peak spike mixed login_429; do
      run_one "$p" "k6/${p}.js"
    done
    ;;
  all-multi-quick)
    run_one multi_smoke k6/multi_tenant_concurrent.js -e MULTI_PROFILE=smoke
    run_one multi_average k6/multi_tenant_concurrent.js -e MULTI_PROFILE=average
    run_one multi_peak k6/multi_tenant_concurrent.js -e MULTI_PROFILE=peak
    run_one multi_spike k6/multi_tenant_concurrent.js -e MULTI_PROFILE=spike
    run_one multi_tenant_concurrent k6/multi_tenant_concurrent.js -e MULTI_PROFILE=default
    run_one portal_burst k6/portal_burst.js
    run_one login_429 k6/login_429.js
    ;;
  all-multi)
    : "${SOAK_DURATION:=30m}"
    run_one multi_smoke k6/multi_tenant_concurrent.js -e MULTI_PROFILE=smoke
    run_one multi_average k6/multi_tenant_concurrent.js -e MULTI_PROFILE=average
    run_one multi_peak k6/multi_tenant_concurrent.js -e MULTI_PROFILE=peak
    run_one multi_spike k6/multi_tenant_concurrent.js -e MULTI_PROFILE=spike
    run_one multi_tenant_concurrent k6/multi_tenant_concurrent.js -e MULTI_PROFILE=default
    run_one portal_burst k6/portal_burst.js
    run_one stress k6/stress.js
    run_one multi_soak k6/multi_tenant_concurrent.js -e MULTI_PROFILE=soak
    run_one login_429 k6/login_429.js
    ;;
  *)
    echo "Unknown profile: $PROFILE"
    exit 1
    ;;
esac

if [[ -f "${ROOT}/scripts/generate-report.mjs" ]]; then
  node "${ROOT}/scripts/generate-report.mjs" --dir "$OUT_DIR" --stamp "$STAMP" || true
fi

mkdir -p "${REPORTS_ROOT}/latest"
cp -f "${OUT_DIR}/"* "${REPORTS_ROOT}/latest/" 2>/dev/null || true
if [[ -f "${OUT_DIR}/overall-summary.html" ]]; then
  cp -f "${OUT_DIR}/overall-summary.html" "${REPORTS_ROOT}/overall-summary.html"
fi

echo "Wrote reports under ${OUT_DIR}"
