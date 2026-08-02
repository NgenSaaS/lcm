#!/usr/bin/env bash
# Orchestrate k6 profiles. Writes to LOADTEST_REPORTS_DIR (default D:/E2E-Reports/loadtest).
# Usage: ./scripts/run-campaign.sh smoke|multi|all-multi-quick|all-multi|all-multi-prod|...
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
  local strict="${1:-0}"
  local url="${BASE_URL%/}/api/health/ready"
  echo "Health gate: $url"
  local out
  out="$(curl -skS --max-time 30 "$url" 2>&1)" || true
  echo "health/ready -> $out"
  if [[ "$strict" == "1" ]]; then
    if echo "$out" | grep -q '"status":"ready"'; then
      return 0
    fi
    return 1
  fi
  return 0
}

STATS_PID=""
start_docker_stats() {
  local label="$1"
  local outfile="${OUT_DIR}/resources-${label}.txt"
  echo "# docker stats every ~60s during ${label}" >"$outfile"
  echo "Resource sampler → $outfile"
  (
    while true; do
      echo "" >>"$outfile"
      echo "=== $(date -u +%Y-%m-%dT%H:%M:%SZ) ===" >>"$outfile"
      docker stats --no-stream >>"$outfile" 2>&1 || echo "docker stats error" >>"$outfile"
      sleep 60
    done
  ) &
  STATS_PID=$!
}

stop_docker_stats() {
  if [[ -n "${STATS_PID}" ]]; then
    kill "$STATS_PID" 2>/dev/null || true
    wait "$STATS_PID" 2>/dev/null || true
    STATS_PID=""
  fi
}

run_one() {
  local name="$1"
  local script="$2"
  shift 2
  echo "=== k6 $name ($script) ==="
  local sample_on=0
  if [[ "${1:-}" == "-sample" ]]; then
    sample_on=1
    shift
  fi
  if [[ $sample_on -eq 1 ]]; then
    start_docker_stats "$name"
  fi
  set +e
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
    -e "PORTAL_DURATION=${PORTAL_DURATION:-}" \
    "$@" \
    --summary-export "${OUT_DIR}/${name}-summary.json" \
    "$script" | tee "${OUT_DIR}/${name}.log"
  local rc=$?
  set -e
  if [[ $sample_on -eq 1 ]]; then
    stop_docker_stats
  fi
  if [[ $rc -ne 0 ]]; then
    echo "WARN: $name exited non-zero ($rc)"
  fi
  return 0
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
  prod_peak)
    run_one prod_peak k6/multi_tenant_concurrent.js -sample -e MULTI_PROFILE=prod_peak
    ;;
  prod_soak)
    : "${SOAK_DURATION:=30m}"
    run_one prod_soak k6/multi_tenant_concurrent.js -e MULTI_PROFILE=prod_soak
    ;;
  prod_stress)
    run_one prod_stress k6/multi_tenant_concurrent.js -sample -e MULTI_PROFILE=prod_stress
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
  all-multi-prod)
    : "${SOAK_DURATION:=30m}"
    : "${CREATE_ENQUIRY:=0}"
    : "${PORTAL_VUS_PER_TENANT:=25}"
    : "${PORTAL_DURATION:=5m}"
    : "${ABORT_ON_HEALTH:=1}"
    echo "NOTE: Capacity profiles expect RATE_LIMIT_ENABLED=false; re-enable before login_429."
    if [[ "${ABORT_ON_HEALTH}" != "0" ]]; then
      echo "ABORT_ON_HEALTH=1: after prod_peak/portal_burst, skip soak/stress if health not ready."
    fi
    run_one multi_smoke k6/multi_tenant_concurrent.js -e MULTI_PROFILE=smoke
    run_one prod_peak k6/multi_tenant_concurrent.js -sample -e MULTI_PROFILE=prod_peak
    abort_capacity=0
    if [[ "${ABORT_ON_HEALTH}" != "0" ]] && ! health_gate 1; then
      echo "WARN: ABORT after prod_peak — skipping portal_burst/prod_soak/prod_stress"
      abort_capacity=1
    fi
    if [[ "$abort_capacity" -eq 0 ]]; then
      run_one portal_burst k6/portal_burst.js -e "PORTAL_VUS_PER_TENANT=${PORTAL_VUS_PER_TENANT}" -e "PORTAL_DURATION=${PORTAL_DURATION}"
      if [[ "${ABORT_ON_HEALTH}" != "0" ]] && ! health_gate 1; then
        echo "WARN: ABORT after portal_burst — skipping prod_soak/prod_stress"
        abort_capacity=1
      fi
    fi
    if [[ "$abort_capacity" -eq 0 ]]; then
      run_one prod_soak k6/multi_tenant_concurrent.js -e MULTI_PROFILE=prod_soak
      run_one prod_stress k6/multi_tenant_concurrent.js -sample -e MULTI_PROFILE=prod_stress
    else
      echo "WARN: skipped capacity profiles due to health abort"
    fi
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
