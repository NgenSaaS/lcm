#!/usr/bin/env bash
# OWASP ZAP full scan against staging / local prod-posture (prep evidence only).
# Not a CREST pen test and not a SOC 2 attestation.
#
# Usage (app stack on lcm-prod_default already up):
#   ./scripts/zap-full-scan.sh
#   ZAP_TARGET=https://web ./scripts/zap-full-scan.sh
#   ZAP_TARGET=https://staging.example.com ./scripts/zap-full-scan.sh
#
# Writes HTML under pentest_reports/ and copies into docs/soc2/evidence/vuln-scans/.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

ZAP_TARGET="${ZAP_TARGET:-http://web}"
OUT_DIR="${OUT_DIR:-pentest_reports}"
EVIDENCE_DIR="${EVIDENCE_DIR:-docs/soc2/evidence/vuln-scans}"
mkdir -p "$OUT_DIR" "$EVIDENCE_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DAY="$(date -u +%Y-%m-%d)"

echo "ZAP full scan → ${ZAP_TARGET}"
docker compose -f docker-compose.security.yml --profile scan run --rm \
  -e ZAP_TARGET="$ZAP_TARGET" \
  zap-full

# Copy newest zap-full-*.html into SOC 2 prep evidence (dated name)
LATEST="$(ls -t "${OUT_DIR}"/zap-full-*.html 2>/dev/null | head -n 1 || true)"
if [[ -n "${LATEST}" ]]; then
  DEST="${EVIDENCE_DIR}/${DAY}-zap-full.html"
  cp -f "${LATEST}" "${DEST}"
  echo "Evidence copy: ${DEST}"
else
  echo "Warning: no zap-full-*.html found under ${OUT_DIR}"
fi

echo "Mark checklist item #21 in docs/security-pentest.md (baseline + full)."
echo "Fill docs/soc2/evidence/templates/scan-load-summary.md — prep only, not attestation."
