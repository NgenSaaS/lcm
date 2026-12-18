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

if ! grep -q 'server_name ngensaas.shop' "$NGINX_CONF"; then
  echo "ERROR: $NGINX_CONF has no ngensaas.shop server_name"
  exit 1
fi

if ! grep -q 'server_name app.ngensaas.shop connect.ngensaas.shop' "$NGINX_CONF"; then
  echo "ERROR: HRMS hosts app.ngensaas.shop / connect.ngensaas.shop missing (wildcard would steal them)"
  exit 1
fi

if ! grep -q 'server_name ngenfreight.ngensaas.shop' "$NGINX_CONF"; then
  echo "ERROR: FastAPI host ngenfreight.ngensaas.shop missing"
  exit 1
fi

if ! grep -q 'proxy_pass http://logistics_crm_saas' "$NGINX_CONF"; then
  echo "ERROR: saas block must proxy_pass http://logistics_crm_saas (not django)"
  exit 1
fi

echo "OK: $NGINX_CONF has HRMS + FastAPI exact hosts + SaaS apex/wildcard"
grep -n 'server_name ' "$NGINX_CONF" | head -40

echo "Probing Rust SaaS from host..."
curl -fsS --max-time 10 http://127.0.0.1:8081/api/health
echo

echo "Probing SaaS web from $CONTAINER..."
REACHED=0
if docker exec "$CONTAINER" wget -qO- --timeout=5 http://logistics-crm-saas-web-1/api/health 2>/dev/null; then
  REACHED=1
  echo
elif docker exec "$CONTAINER" wget -qO- --timeout=5 http://host.docker.internal:8081/api/health 2>/dev/null; then
  REACHED=1
  echo
elif docker exec "$CONTAINER" wget -qO- --timeout=5 http://172.17.0.1:8081/api/health 2>/dev/null; then
  REACHED=1
  echo
fi

if [[ "$REACHED" != "1" ]]; then
  echo "ERROR: nginx container cannot reach SaaS web (logistics-crm-saas-web-1 or host :8081)"
  echo "  docker network connect logistics-crm-saas_default $CONTAINER"
  exit 1
fi

echo "nginx -t && reload..."
docker exec "$CONTAINER" nginx -t
docker exec "$CONTAINER" nginx -s reload

echo "Public smoke..."
curl -fsS --max-time 20 https://ngensaas.shop/api/health
echo
echo "Done."
