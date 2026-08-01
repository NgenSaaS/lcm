# Focus-group handoff pack (local alpha)

**URL:** https://alpha.exphosted.com:8443  
**Compose:** `docker-compose.prod.yml` + `docker-compose.prod.local.yml` + `.env.prod.local` (`-p lcm-prod`)

## Hosts / TLS

Add to hosts file if needed:

```
127.0.0.1 alpha.exphosted.com
```

Use port **8443** (not 443). Accept the local TLS cert in the browser.

## Role credentials (demo seed)

| Role | Email | Password |
|------|-------|----------|
| admin | `admin@alpha.demo` | `Demo#Verify2026!` |
| sales | `sales@alpha.demo` | `demo` |
| pricing | `pricing@alpha.demo` | `demo` |
| pricing2 | `pricing2@alpha.demo` | `demo` |
| boss | `boss@alpha.demo` | `demo` |
| portal | `portal@alpha.demo` | `Demo#Portal2026!` |

Rotate these before inviting external focus-group users.

## Happy path (facilitator)

1. Sales — create client (unique email) → enquiry with pricing assignees  
2. Pricing / pricing2 — save two price options on assigned lines  
3. Sales — quotation **Sent** → open public respond link → **Accept**  
4. Sales — invoice from accepted quote → download Invoice PDF  
5. Portal — confirm lists show quotation/invoice  

## Non-goals (still stubbed)

See [focus-group-staging-gate.md](./focus-group-staging-gate.md): billing checkout, self-serve signup, email-template writes, webhook settings CRUD, CargoAi book.

## E2E report

```powershell
$env:E2E_BASE_URL="https://alpha.exphosted.com:8443"
$env:E2E_TENANT_SLUG="alpha"
npm run test:e2e:focus
npm run test:e2e:focus:report
```

HTML archive: `artifacts/focus-group-e2e/index.html`

## Rebuild reminder

After recreating `api`, restart `web` so nginx picks up new upstream IPs:

```powershell
$env:DOCKER_BUILDKIT = "1"; $env:COMPOSE_DOCKER_CLI_BUILD = "1"
docker compose -f docker-compose.prod.yml -f docker-compose.prod.local.yml --env-file .env.prod.local -p lcm-prod up --build -d api portal-api web
docker compose -f docker-compose.prod.yml -f docker-compose.prod.local.yml --env-file .env.prod.local -p lcm-prod restart web
```

## Feedback

Collect session notes against the gate matrix (module × role × CRUD) and file gaps as issues tagged `focus-group`.
