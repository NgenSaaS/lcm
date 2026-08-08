#!/usr/bin/env bash
# Run on the VPS as root. Syncs SaaS nginx routing and reloads hrms-nginx.
# Usage:
#   scp vps/nginx.conf root@VPS:/home/hrms/nginx.conf
#   scp vps/apply-saas-nginx.sh root@VPS:/tmp/ && ssh root@VPS bash /tmp/apply-saas-nginx.sh
set -euo pipefail

NGINX_CONF="${NGINX_CONF:-/home/hrms/nginx.conf}"
CONTAINER="${HRMS_NGINX_CONTAINER:-hrms-nginx-1}"

if [[ ! -f "$NGINX_CONF" ]]; then
  echo "ERROR: missing $NGINX_CONF"
  exit 1
fi

if ! grep -q 'server_name saas.tsvhrms.online' "$NGINX_CONF"; then
  echo "ERROR: $NGINX_CONF has no saas.tsvhrms.online server_name"
  exit 1
fi

if ! grep -q 'proxy_pass http://logistics_crm_saas' "$NGINX_CONF"; then
  echo "ERROR: saas block must proxy_pass http://logistics_crm_saas (not django)"
  exit 1
fi

if ! grep -q 'host.docker.internal:8081\|172.17.0.1:8081' "$NGINX_CONF"; then
  echo "ERROR: logistics_crm_saas upstream must target host :8081"
  exit 1
fi

echo "OK: $NGINX_CONF has saas → :8081"
grep -n -A8 'logistics_crm_saas\|saas.tsvhrms' "$NGINX_CONF" | head -40

echo "Probing CRM from host..."
curl -fsS --max-time 10 http://127.0.0.1:8081/api/health
echo

echo "Probing CRM from $CONTAINER..."
REACHED=0
if docker exec "$CONTAINER" wget -qO- --timeout=5 http://host.docker.internal:8081/api/health 2>/dev/null; then
  REACHED=1
  echo
elif docker exec "$CONTAINER" wget -qO- --timeout=5 http://172.17.0.1:8081/api/health 2>/dev/null; then
  REACHED=1
  echo
  echo "Switching upstream to 172.17.0.1:8081 (host.docker.internal unreachable)"
  sed -i 's|server host.docker.internal:8081;|# server host.docker.internal:8081;|' "$NGINX_CONF"
  sed -i 's|# server 172.17.0.1:8081;|server 172.17.0.1:8081;|' "$NGINX_CONF"
  if ! grep -q 'server 172.17.0.1:8081;' "$NGINX_CONF"; then
    sed -i 's|server host.docker.internal:8081;|server 172.17.0.1:8081;|' "$NGINX_CONF"
  fi
fi

if [[ "$REACHED" != "1" ]]; then
  echo "ERROR: nginx container cannot reach host :8081"
  echo "Add to hrms-nginx service and recreate:"
  echo "  extra_hosts:"
  echo "    - \"host.docker.internal:host-gateway\""
  exit 1
fi

echo "nginx -t && reload..."
docker exec "$CONTAINER" nginx -t
docker exec "$CONTAINER" nginx -s reload

echo "Public smoke..."
curl -fsS --max-time 20 https://saas.tsvhrms.online/api/health
echo
echo "Done."
