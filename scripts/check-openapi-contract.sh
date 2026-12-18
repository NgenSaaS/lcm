# OpenAPI contract CI helper
# Usage: ./scripts/check-openapi-contract.sh http://127.0.0.1:8080

set -euo pipefail
BASE="${1:-http://127.0.0.1:8080}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
GOLDEN="$ROOT/contracts/openapi.v1.json"
TMP="$(mktemp)"

curl -fsS "$BASE/openapi.json" -o "$TMP"
python - <<'PY' "$GOLDEN" "$TMP"
import json, sys
golden = json.load(open(sys.argv[1], encoding="utf-8"))
live = json.load(open(sys.argv[2], encoding="utf-8"))
missing = [p for p in golden.get("paths", {}) if p not in live.get("paths", {})]
if missing:
    print("Missing paths in live OpenAPI:", ", ".join(missing))
    sys.exit(1)
print("Contract OK: all golden paths present")
PY
