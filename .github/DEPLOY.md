# GitHub Actions CI/CD setup

Workflow: [`.github/workflows/ci-cd.yml`](workflows/ci-cd.yml)

## What runs when

| Event | Tests | Build & push images | Deploy |
|--------|-------|---------------------|--------|
| Pull request → `main` / `develop` / `feature/rust-backend-rewrite` | Yes | No | No |
| Push to `develop` | Yes | Yes (`:staging` + `:sha`) | **staging** environment |
| Push to `main` (e.g. after PR merge) | Yes | Yes (`:latest` + `:sha`) | **production** environment |
| Push to `feature/rust-backend-rewrite` | Yes | Yes (`:saas` + `:sha`) | **saas** → [https://ngensaas.shop](https://ngensaas.shop) |

Deploy runs only if tests pass and images are pushed successfully. Deploy always uses the **immutable commit SHA** (`github.sha`) as `IMAGE_TAG`, not the floating `:saas` / `:staging` / `:latest` alias.

## Env ownership (VPS `.env` vs GitHub Environments)

**You cannot drop the VPS `.env` and rely only on GitHub Environments with the current pipeline.** Ownership is split on purpose:

| Store | Owns | Examples |
|-------|------|----------|
| **VPS** `$VPS_DEPLOY_PATH/.env` | Durable runtime / volume-bound secrets + domain posture | `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `JWT_SECRET`, `ROOT_DOMAIN`, `CORS_ORIGINS`, `WEB_PORT`, `ENVIRONMENT`, auth cookie / HSTS flags; optional `STRIPE_*` / `BREVO_*` / `RAZORPAY_*` |
| **GitHub Environment** (`saas` / `staging` / `production`) | CD credentials + bootstrap/seed only | `DOCKERHUB_*`, `VPS_*`, `PLATFORM_ADMIN_PASSWORD`, `DEMO_TENANT_ADMIN_PASSWORD`, `DEMO_PORTAL_PASSWORD`, `DEMO_STAFF_PASSWORD` (required, strong), optional `PLATFORM_ADMIN_EMAIL`, optional `VITE_GA_MEASUREMENT_ID` (baked into web image at build) |
| **CI web image build** | Frontend bake-ins (not runtime `.env`) | `VITE_API_BASE_URL=` (empty), `VITE_ROOT_DOMAIN`, optional `VITE_GA_MEASUREMENT_ID` — **never** put `VITE_*` on the VPS |

Why keep DB/JWT/Redis on the host:

- SaaS deploy **requires** `$VPS_DEPLOY_PATH/.env` ([`scripts/deploy-saas-remote.sh`](../scripts/deploy-saas-remote.sh)); staging/production SSH still sources `.env` before `compose up`.
- Compose interpolates `${POSTGRES_PASSWORD:?}`, `${JWT_SECRET:?}`, `${CORS_ORIGINS:?}`, `${REDIS_PASSWORD:?}`.
- Postgres/Redis passwords are tied to Docker volumes — rotating them casually from GitHub without volume recreate breaks the data plane.
- Manual rollback on the VPS needs those values without opening Actions.

Do **not** duplicate bootstrap passwords into VPS `.env` for CD (CI injects them). Keep generating VPS secrets once (`openssl rand -hex 16` / `32`) and rotate rarely on purpose.

Templates: [`vps/.env.saas.example`](../vps/.env.saas.example) (Hostinger SaaS), [`vps/.env.example`](../vps/.env.example) (generic).

### Trigger a full SaaS deploy

Any push to `feature/rust-backend-rewrite` runs the full pipeline (tests → build/push `:sha` + `:saas` → `deploy-saas` → health → `demo-seed` bootstrap).

Before relying on a green deploy:

1. VPS `~/logistics-crm-saas/.env` exists with `ROOT_DOMAIN=ngensaas.shop`, `CORS_ORIGINS=https://ngensaas.shop,http://ngensaas.shop`, `WEB_PORT=8081`, and DB/Redis/JWT secrets (see [`vps/.env.saas.example`](../vps/.env.saas.example)). **Do not set `VITE_*` in this file.**
2. GitHub Environment **`saas`** has `PLATFORM_ADMIN_PASSWORD` and `DEMO_TENANT_ADMIN_PASSWORD` (plus VPS/Docker Hub secrets). When ready for apex analytics, add **`VITE_GA_MEASUREMENT_ID=G-XXXXXXXX`** to the environment — it is baked into the web image at build time and loads only after cookie consent Accept on the marketing site.
3. Nginx + DNS + cert already accept `ngensaas.shop` and `*.ngensaas.shop` (see [`vps/README.md`](../vps/README.md)).
4. Greenfield DB: CD runs **`lcm-migrate upgrade`** (`logistics-crm-migrate` / profile `migrate`: baseline SQL if `users` missing, then sqlx) before `demo-seed`.

### CD gates (no Python)

| Gate | What it runs |
|------|----------------|
| Frontend (Vitest) | `npm run test` |
| Lint (ESLint) | `npm run lint` |
| Security | `npm audit --omit=dev --audit-level=high` |
| E2E smoke | Playwright `@smoke` excluding `@api` (`VITE_LOCAL_CRM_ONLY`) |
| Rust backend | `cargo fmt` / clippy / tests / migrate (`backend-rs`) |

Legacy FastAPI (`backend/` on **`main`** / tag `archive/python-backend`) pytest, Bandit, and pip-audit are **not** CD gates on this branch. Production API for this workflow is Rust (`crm-api` / `portal-api`).

### Concurrency

- `main` / `develop`: superseded workflow runs are cancelled.
- `feature/rust-backend-rewrite`: runs **queue** (no cancel) so a mid-`compose up` is not aborted. The `deploy-saas` job also uses concurrency group `deploy-saas-tsvhrms` with `cancel-in-progress: false`.

## Repository secrets

Add under **Settings → Secrets and variables → Actions**:

| Secret | Required | Description |
|--------|----------|-------------|
| `DOCKERHUB_USERNAME` | Yes | Docker Hub user or org |
| `DOCKERHUB_TOKEN` | Yes | Docker Hub access token (not password) |
| `VPS_HOST` | For deploy | Server IP or hostname |
| `VPS_USER` | For deploy | SSH user (e.g. `ubuntu`) |
| `VPS_SSH_KEY` | For deploy | Private key (full PEM) |
| `VPS_DEPLOY_PATH` | For deploy | Directory on VPS. **SaaS must be** `/home/<user>/logistics-crm-saas` (not the FastAPI `logistics-crm-deploy` path) |
| `PLATFORM_ADMIN_EMAIL` | Bootstrap | Default `reachpraburaj@gmail.com` if unset |
| `PLATFORM_ADMIN_PASSWORD` | Bootstrap (**required**) | Hardened password (`openssl rand -base64 24`); stable across deploys |
| `DEMO_TENANT_ADMIN_PASSWORD` | Bootstrap (**required**) | Shared password for `admin@{alpha,bravo,charlie}.demo` |
| `DEMO_PORTAL_PASSWORD` | Bootstrap | Portal users — **required**, must pass the password policy (no default since security fix C3) |
| `DEMO_STAFF_PASSWORD` | Bootstrap | Staff roles — **required**, must pass the password policy (no default since security fix C3) |

After each successful deploy, CD runs `lcm-seed` (image `logistics-crm-seed`) and writes `$VPS_DEPLOY_PATH/BOOTSTRAP_CREDENTIALS.txt` (`chmod 600`). It contains URLs and login emails only; seed output is kept out of CI logs, and passwords are never printed (security fix C3) — they are the Environment secrets above.

**Build & push** jobs use the GitHub **Environment** for the branch (`saas` / `staging` / `production`), so put `DOCKERHUB_USERNAME` + `DOCKERHUB_TOKEN` on that environment (repo-level alone is not enough if the job is environment-scoped). VPS secrets and bootstrap passwords likewise belong on the deploy environment.

## GitHub environments

1. **Settings → Environments** → create `staging`, `production`, and **`saas`**.
2. Attach per-environment secrets: `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_DEPLOY_PATH`.
3. Optional: required reviewers on `production`.
4. For **`saas`** (recommended):
   - **Deployment branches** → restrict to `feature/rust-backend-rewrite` only.
   - No required reviewers (fast branch CD) unless you want a manual pause.
   - Use a dedicated deploy SSH key with access to the deploy user / docker group only.

### Environment: `saas` (Hostinger → ngensaas.shop)

**Parallel stack:** Rust SaaS is a **new** Compose project. The existing FastAPI stack (`logistics-crm-deploy` on host **:8080**) must stay untouched.

| Secret | Example |
|--------|---------|
| `VPS_HOST` | Hostinger VPS public IP or hostname |
| `VPS_USER` | SSH user on the VPS |
| `VPS_SSH_KEY` | ed25519/RSA private key PEM |

**`VPS_SSH_KEY` must be the full private key file**, including header/footer lines. CI rejects secrets that are empty, `.pub`-only, password text, or body-without-`BEGIN`.

```powershell
# Copy the private key (NOT deploy_saas.pub) into the clipboard, then paste into
# GitHub → Settings → Environments → saas → VPS_SSH_KEY
Get-Content -Raw .\deploy_saas | Set-Clipboard
```

The pasted value must look like:

```text
-----BEGIN OPENSSH PRIVATE KEY-----
...
-----END OPENSSH PRIVATE KEY-----
```

Verify locally before updating the secret:

```powershell
ssh -i .\deploy_saas -o IdentitiesOnly=yes root@YOUR_VPS_HOST "echo ok"
```
| `VPS_DEPLOY_PATH` | `/home/<user>/logistics-crm-saas` (**not** `…/logistics-crm-deploy`) |

| Stack | Dir / project | Host port | Images |
|-------|---------------|-----------|--------|
| FastAPI (legacy) | `~/logistics-crm-deploy` | **8080** | leave as-is (`:staging`); do not `pull`/`up` from SaaS CD |
| Rust SaaS | `~/logistics-crm-saas` (`-p logistics-crm-saas`) | **8081** | new builds `:sha` + `:saas` |

CI forces `WEB_PORT=8081` and refuses a deploy path containing `logistics-crm-deploy`. HRMS nginx terminates TLS on **:443**. Exact hosts `app` / `connect` → HRMS, `ngenfreight` → FastAPI; `ngensaas.shop` and remaining `*.ngensaas.shop` → SaaS web. See [`vps/README.md`](../vps/README.md).

## One-time VPS setup

### Legacy FastAPI (unchanged)

```bash
# Already running — do not use for SaaS CD
# ~/logistics-crm-deploy  →  host :8080
```

### Rust SaaS (new)

```bash
mkdir -p ~/logistics-crm-saas
cd ~/logistics-crm-saas
```

Copy from the repo:

- `docker-compose.deploy.yml`
- `.env` from [`.env.deploy.example`](../.env.deploy.example) / [`vps/.env.example`](../vps/.env.example) (fill real passwords — **new** Postgres password OK; this is a fresh DB volume)

Use **UTF-8 LF** line endings (not Windows CRLF). If you edited `.env` on Windows, on the VPS run:

```bash
sed -i 's/\r$//' ~/logistics-crm-saas/.env
```

CI’s `deploy-saas-remote.sh` also strips CRLF/BOM before sourcing, but keeping LF on disk avoids other tools choking.

```bash
export DOCKERHUB_USER=yourdockerhub
export IMAGE_TAG=<sha-or-saas>
export WEB_PORT=8081
export COMPOSE_PROJECT_NAME=logistics-crm-saas
docker compose -p logistics-crm-saas -f docker-compose.deploy.yml pull
docker compose -p logistics-crm-saas -f docker-compose.deploy.yml up -d
```

CI sets `IMAGE_TAG` to the commit SHA (`github.sha`) on each deploy and forces `WEB_PORT=8081`.

### SaaS Hostinger checklist (before first `feature/rust-backend-rewrite` deploy)

1. **Leave FastAPI alone** — do not stop `logistics-crm-deploy-*` containers; optional backup of the old DB is fine but SaaS uses its **own** Postgres volume.
2. **Create** `~/logistics-crm-saas/.env` from [`vps/.env.saas.example`](../vps/.env.saas.example) (never commit). This file is **required** for CD — GitHub Environment secrets do not replace DB/JWT/Redis. Minimum:

```bash
CORS_ORIGINS=https://ngensaas.shop,http://ngensaas.shop
# Apex host = platform control plane; tenants at {slug}.ngensaas.shop
ROOT_DOMAIN=ngensaas.shop
DEFAULT_TENANT_SLUG=default
WEB_PORT=8081
ENVIRONMENT=production
AUTH_COOKIE_SECURE=true
TRUST_FORWARDED_FOR=true
POSTGRES_PASSWORD=<openssl-rand-hex-16>
REDIS_PASSWORD=<openssl-rand-hex-16>
JWT_SECRET=<openssl-rand-hex-32>
# IMAGE_TAG is overwritten by CI to github.sha on each deploy (do not rely on IMAGE_TAG=dev/staging in .env for CD)
# Do not paste PLATFORM_* / DEMO_* passwords into .env for CD — use GitHub Environment secrets.
```

3. **DNS (Cloudflare)**:
   - `ngensaas.shop` A/AAAA → VPS IP (Rust marketing + platform; `ROOT_DOMAIN`).
   - `*.ngensaas.shop` → **same IP** (tenant CRM: `alpha` / `bravo` / `charlie`, …).
   - Same wildcard also covers `app`, `connect`, `ngenfreight`, `saas` — nginx exact `server_name`s send those to HRMS / FastAPI / apex redirect, not Rust SaaS.
   - Do **not** seed tenants named `app`, `connect`, `ngenfreight`, or `www`.
4. **HRMS nginx**: sync [`vps/nginx.conf`](../vps/nginx.conf) to `/home/hrms/nginx.conf` (exact hosts before the SaaS wildcard). Cert: `ngensaas.shop` + `*.ngensaas.shop`. Keep `Host $host`.
5. GitHub Environment `saas` → `VPS_DEPLOY_PATH=/home/<user>/logistics-crm-saas` plus bootstrap secrets (`PLATFORM_ADMIN_PASSWORD`, `DEMO_TENANT_ADMIN_PASSWORD`, …).
6. Post-deploy smoke (also run by CI): `curl -fsS https://ngensaas.shop/api/health` and `curl -fsS http://127.0.0.1:8081/api/health`.
7. Tenant smoke (after DNS/nginx/cert): `curl -fsS https://alpha.ngensaas.shop/api/health` then login as `admin@alpha.demo`. Confirm `https://app.ngensaas.shop` is HRMS (not CRM) and `https://ngenfreight.ngensaas.shop` is FastAPI.
8. **Logins after green deploy:**
   - Platform: `https://ngensaas.shop/login` → lands on `/platform`.
   - Tenant: `https://alpha.ngensaas.shop/login` as `admin@alpha.demo`.
   - FastAPI (legacy): `https://ngenfreight.ngensaas.shop` — CORS on `~/logistics-crm-deploy/.env` must include that origin (not the SaaS `.env`).
   - Logins (URLs + emails): `cat ~/logistics-crm-saas/BOOTSTRAP_CREDENTIALS.txt` on the VPS. Passwords are **not** written anywhere by the deploy — they are the GitHub Environment secrets you set.

### Bootstrap credentials file (example)

```text
# Generated … IMAGE_TAG=…
---BOOTSTRAP_CREDENTIALS_BEGIN---
platform_url=https://ngensaas.shop/login
platform_email=reachpraburaj@gmail.com
tenant_alpha_url=https://alpha.ngensaas.shop/login
tenant_alpha_admin_email=admin@alpha.demo
tenant_alpha_portal_email=portal@alpha.demo
…
passwords=(from deployment secrets: …)
---BOOTSTRAP_CREDENTIALS_END---
```

Re-deploys upsert the same users (idempotent); passwords refresh only when you change the Environment secrets.
## Branch strategy

- **`develop`** → QA/staging images (`:staging`) and staging deploy.
- **`main`** → production images (`:latest`) and production deploy.
- **`feature/rust-backend-rewrite`** → SaaS preview/prod-on-Hostinger (`:saas` + `:sha`) → [https://ngensaas.shop](https://ngensaas.shop).

Create `develop` if it does not exist: `git checkout -b develop && git push -u origin develop`.

## Manual deploy / rollback (SaaS Rust stack only)

```bash
ssh user@your-vps
cd ~/logistics-crm-saas
export DOCKERHUB_USER=praburaj0605
export WEB_PORT=8081
export COMPOSE_PROJECT_NAME=logistics-crm-saas
# Prefer a previous green SHA from the Actions run (not floating :saas unless intentional)
export IMAGE_TAG=<previous_sha>
docker compose -p logistics-crm-saas -f docker-compose.deploy.yml pull
docker compose -p logistics-crm-saas -f docker-compose.deploy.yml up -d
curl -fsS http://127.0.0.1:8081/api/health
curl -fsS https://ngensaas.shop/api/health
```

PgBouncer auth is generated inside the container from `POSTGRES_PASSWORD` / `DB_*` (do **not** bind-mount `pgbouncer-userlist.txt` — that caused Permission denied crash loops on Hostinger).

If the Actions job fails **after** `compose up`, containers may already be on the new SHA — roll back with the previous SHA as above. FastAPI on `:8080` is unaffected.

## Images built

- `{DOCKERHUB_USERNAME}/logistics-crm-api` (Rust `crm-api`)
- `{DOCKERHUB_USERNAME}/logistics-crm-portal-api` (Rust `portal-api`)
- `{DOCKERHUB_USERNAME}/logistics-crm-web`
- `{DOCKERHUB_USERNAME}/logistics-crm-weasyprint`

Rust API images are built **sequentially** in one job from a shared multi-bin Dockerfile (`backend-rs/Dockerfile`) so shared crates compile once. Deploy also requires the reusable [`rust-backend`](workflows/rust-backend.yml) workflow to pass (fmt, clippy, tests, migrate).
