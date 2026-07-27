#!/usr/bin/env bash
# Orchestrate k6 profiles. Usage: ./scripts/run-campaign.sh smoke|average|peak|spike|soak|stress|mixed|login_429|all-quick
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PROFILE="${1:-smoke}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_DIR="${ROOT}/results/${STAMP}"
mkdir -p "$OUT_DIR"

: "${BASE_URL:=http://127.0.0.1:8000}"
: "${LOAD_EMAIL:=admin@demo.com}"

if [[ -z "${LOAD_PASSWORD:-}" ]]; then
  echo "WARN: LOAD_PASSWORD unset — email-only login may fail on production posture"
fi

run_one() {
  local name="$1"
  echo "=== k6 $name ==="
  k6 run \
    -e "BASE_URL=${BASE_URL}" \
    -e "LOAD_EMAIL=${LOAD_EMAIL}" \
    -e "LOAD_PASSWORD=${LOAD_PASSWORD:-}" \
    -e "TENANT_SLUG=${TENANT_SLUG:-}" \
    --summary-export "${OUT_DIR}/${name}-summary.json" \
    "k6/${name}.js" | tee "${OUT_DIR}/${name}.log"
}

case "$PROFILE" in
  smoke|average|peak|spike|soak|stress|mixed|login_429)
    run_one "$PROFILE"
    ;;
  all-quick)
    # Skip long soak/stress — for CI / first baseline day
    for p in smoke average peak spike mixed login_429; do
      run_one "$p" || echo "WARN: $p exited non-zero (see log)"
    done
    ;;
  *)
    echo "Unknown profile: $PROFILE"
    exit 1
    ;;
esac

REPORT="${OUT_DIR}/REPORT.md"
{
  echo "# Load campaign run ${STAMP}"
  echo
  echo "- BASE_URL: \`${BASE_URL}\`"
  echo "- Profile: \`${PROFILE}\`"
  echo "- Fill SLO table from [docs/load-test-report-TEMPLATE.md](../../docs/load-test-report-TEMPLATE.md)"
  echo "- Artifacts: \`${OUT_DIR}\`"
} > "$REPORT"
echo "Wrote $REPORT"
