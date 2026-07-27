#!/usr/bin/env bash
# OWASP ZAP baseline against staging (prep only — not a full pen test).
# Requires Docker. Usage:
#   TARGET_URL=https://staging.example.com ./scripts/zap-baseline.sh
set -euo pipefail
TARGET_URL="${TARGET_URL:?Set TARGET_URL to staging HTTPS origin}"
OUT_DIR="${OUT_DIR:-docs/security-zap-reports}"
mkdir -p "$OUT_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
REPORT_HTML="${OUT_DIR}/zap-baseline-${STAMP}.html"

echo "ZAP baseline → ${TARGET_URL}"
docker run --rm -t \
  -v "$(pwd)/${OUT_DIR}:/zap/wrk:rw" \
  ghcr.io/zaproxy/zaproxy:stable \
  zap-baseline.py -t "$TARGET_URL" -r "zap-baseline-${STAMP}.html" -I || true

echo "Report (if generated): ${REPORT_HTML}"
echo "Mark checklist item #21 in docs/security-pentest.md"
