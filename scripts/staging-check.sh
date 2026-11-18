#!/usr/bin/env bash
# Staging / production go-live check — API, security headers and workspace isolation,
# no browser needed. Read-only: it signs in once and only issues GET requests (plus one
# unauthenticated POST to the lead webhook, which must be refused).
#
# Usage (Git Bash / WSL / Linux / macOS):
#   BASE=https://alpha.example.com \
#   OTHER_BASE=https://bravo.example.com \
#   STAFF_EMAIL=admin@alpha.demo STAFF_PASSWORD='…' \
#   ./scripts/staging-check.sh
#
# Optional: EXPECT_ENV=staging (default: production), CURL_OPTS="-k" for a self-signed
# certificate (local production mode on :8443).
# Exit code = number of failed checks (0 = all good). Warnings never fail the run.
set -uo pipefail

BASE=${BASE:?Set BASE, e.g. https://alpha.example.com}
BASE=${BASE%/}
OTHER_BASE=${OTHER_BASE:-}
OTHER_BASE=${OTHER_BASE%/}
EXPECT_ENV=${EXPECT_ENV:-production}
CURL_OPTS=${CURL_OPTS:-}
pass=0; fail=0; warn=0
ok()   { pass=$((pass + 1)); printf '  \033[32mPASS\033[0m %s\n' "$1"; }
bad()  { fail=$((fail + 1)); printf '  \033[31mFAIL\033[0m %s\n' "$1"; }
note() { warn=$((warn + 1)); printf '  \033[33mWARN\033[0m %s\n' "$1"; }
c()    { curl -sS -m 20 $CURL_OPTS "$@"; }
code() { c -o /dev/null -w '%{http_code}' "$@" 2>/dev/null || echo 000; }
json() { python3 -c "import sys,json; d=json.load(sys.stdin); print($1)" 2>/dev/null; }

echo "Go-live check · $BASE · $(date -u +%Y-%m-%dT%H:%MZ)"

echo "1. Health"
h=$(c "$BASE/api/health")
[ "$(echo "$h" | json "d.get('status')")" = "ok" ] && ok "/api/health is ok" || bad "/api/health: $h"
env=$(echo "$h" | json "d.get('environment')")
[ "$env" = "$EXPECT_ENV" ] && ok "environment = $env" || bad "environment = '$env' (expected $EXPECT_ENV)"
r=$(c "$BASE/api/health/ready")
echo "$r" | grep -q '"postgres":"ok"' && ok "database reachable" || bad "ready: $r"
echo "$r" | grep -q '"redis":"ok"' && ok "Redis reachable (sign-out list, rate limits, OAuth state)" || bad "Redis not ok: $r"

echo "2. Transport and headers"
case "$BASE" in https://*) ok "HTTPS";; *) bad "BASE is not https";; esac
hdr=$(c -D - -o /dev/null "$BASE/")
echo "$hdr" | grep -qi '^strict-transport-security:' && ok "HSTS header" || bad "no Strict-Transport-Security header"
echo "$hdr" | grep -qi '^content-security-policy:' && ok "Content-Security-Policy header" || bad "no Content-Security-Policy header"
echo "$hdr" | grep -qi '^x-content-type-options: *nosniff' && ok "X-Content-Type-Options: nosniff" || bad "no X-Content-Type-Options: nosniff"
echo "$hdr" | grep -qiE "^x-frame-options:|frame-ancestors 'none'" && ok "clickjacking protection" || bad "no X-Frame-Options / frame-ancestors"
pub=""
for p in /docs /openapi.json /api/docs; do
  s=$(code "$BASE$p"); [ "$s" != "200" ] || pub="$pub $p"
done
[ -z "$pub" ] && ok "API docs not public (/docs, /openapi.json)" || bad "API docs public:$pub"
cors=$(c -D - -o /dev/null -X OPTIONS -H 'Origin: https://evil.example' -H 'Access-Control-Request-Method: GET' "$BASE/api/enquiries")
echo "$cors" | grep -qi 'access-control-allow-origin: *https://evil.example' && bad "CORS allows a foreign origin" || ok "CORS refuses a foreign origin"
html=$(c "$BASE/")
echo "$html" | grep -q 'fonts.googleapis.com' && note "index.html still loads Google Fonts" || ok "no Google Fonts on first load"

echo "3. Signed-out access is refused"
for p in /api/enquiries /api/clients /api/invoices /api/analytics/dashboard; do
  s=$(code "$BASE$p"); [ "$s" = "401" ] || [ "$s" = "403" ] && ok "$p without sign-in → $s" || bad "$p without sign-in → $s"
done
s=$(code -X POST -H 'Content-Type: application/json' -d '{}' "$BASE/hooks/leads/email")
case "$s" in 2*) bad "lead webhook accepted a request without a token ($s)";; *) ok "lead webhook refuses a request without a token ($s)";; esac

if [ -z "${STAFF_EMAIL:-}" ] || [ -z "${STAFF_PASSWORD:-}" ]; then
  note "STAFF_EMAIL / STAFF_PASSWORD not set — skipping signed-in and isolation checks"
else
  echo "4. Signed in"
  login=$(c -H 'Content-Type: application/json' -d "{\"email\":\"$STAFF_EMAIL\",\"password\":\"$STAFF_PASSWORD\"}" "$BASE/api/auth/login")
  tok=$(echo "$login" | json "d.get('accessToken') or ''")
  if [ "$(echo "$login" | json "d.get('mfaRequired')")" = "True" ]; then
    note "account has MFA — use a staging test account without MFA for this script"
  elif [ -z "$tok" ]; then
    bad "sign-in failed: $(echo "$login" | head -c 200)"
  else
    ok "sign-in"
    A=(-H "Authorization: Bearer $tok")
    for p in /api/enquiries /api/clients /api/quotations /api/invoices /api/settings/appearance /api/app/shell; do
      s=$(code "${A[@]}" "$BASE$p"); [ "$s" = "200" ] && ok "GET $p" || bad "GET $p → $s"
    done
    d=$(c "${A[@]}" "$BASE/api/analytics/dashboard")
    echo "$d" | grep -q '"enquiryByStatus"' && ok "dashboard has status counts" || bad "dashboard missing enquiryByStatus: $(echo "$d" | head -c 160)"
    n=$(echo "$d" | json "len(d.get('revenueTrend') or [])")
    [ "$n" = "6" ] && ok "dashboard has 6-month revenue trend" || note "dashboard revenueTrend has $n months (pricing role sees none)"
    theme=$(c "${A[@]}" "$BASE/api/settings/appearance" | json "d.get('themeId')")
    [ -n "$theme" ] && ok "workspace look = $theme" || note "no workspace look returned"
    e=$(c "${A[@]}" "$BASE/api/enquiries/%27%22--does-not-exist")
    echo "$e" | grep -qiE 'sqlx|postgres|panicked|stack|syntax error|/src/' && bad "error response leaks internals: $(echo "$e" | head -c 160)" || ok "error responses hide internals"

    echo "5. Workspace isolation"
    if [ -n "$OTHER_BASE" ]; then
      for p in /api/enquiries /api/clients /api/invoices; do
        s=$(code "${A[@]}" "$OTHER_BASE$p")
        case "$s" in 401|403) ok "$(basename "$BASE" | cut -d. -f1) token on other workspace $p → $s";; *) bad "token from $BASE accepted on $OTHER_BASE$p ($s)";; esac
      done
    else
      note "OTHER_BASE not set — skipping cross-workspace check"
    fi
    c -X POST "${A[@]}" -o /dev/null "$BASE/api/auth/logout" || true
    s=$(code "${A[@]}" "$BASE/api/enquiries")
    [ "$s" = "401" ] && ok "token refused after sign-out" || note "token after sign-out → $s (cookie-only sign-out?)"
  fi
fi

echo
echo "Result: $pass passed · $fail failed · $warn warnings"
exit "$fail"
