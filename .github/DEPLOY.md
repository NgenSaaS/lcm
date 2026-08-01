# GitHub Actions CI/CD setup

Workflow: [`.github/workflows/ci-cd.yml`](workflows/ci-cd.yml)

## What runs when

| Event | Tests | Build & push images | Deploy |
|--------|-------|---------------------|--------|
| Pull request → `main` / `develop` | Yes | No | No |
| Push to `develop` | Yes | Yes (`:staging` + `:sha`) | **staging** environment |
| Push to `main` (e.g. after PR merge) | Yes | Yes (`:latest` + `:sha`) | **production** environment |

Deploy runs only if tests pass and images are pushed successfully.

## Repository secrets

Add under **Settings → Secrets and variables → Actions**:

| Secret | Required | Description |
|--------|----------|-------------|
| `DOCKERHUB_USERNAME` | Yes | Docker Hub user or org |
| `DOCKERHUB_TOKEN` | Yes | Docker Hub access token (not password) |
| `VPS_HOST` | For deploy | Server IP or hostname |
| `VPS_USER` | For deploy | SSH user (e.g. `ubuntu`) |
| `VPS_SSH_KEY` | For deploy | Private key (full PEM) |
| `VPS_DEPLOY_PATH` | For deploy | Directory on VPS, e.g. `/home/ubuntu/logistics-crm-deploy` |

Use **environment** secrets (`staging`, `production`) if staging and production use different hosts or paths.

## GitHub environments (recommended)

1. **Settings → Environments** → create `staging` and `production`.
2. Attach secrets per environment (different `VPS_HOST` / `VPS_DEPLOY_PATH` if needed).
3. Optional: required reviewers on `production` before deploy.

## One-time VPS setup

```bash
mkdir -p ~/logistics-crm-deploy
cd ~/logistics-crm-deploy
```

Copy from the repo:

- `docker-compose.deploy.yml`
- `.env` from [`.env.deploy.example`](../.env.deploy.example) (fill real passwords)

```bash
# On the VPS — set IMAGE_TAG to a tag you have pushed, e.g. staging or a commit SHA
export DOCKERHUB_USER=yourdockerhub
export IMAGE_TAG=staging
docker compose -f docker-compose.deploy.yml pull
docker compose -f docker-compose.deploy.yml up -d
```

CI sets `IMAGE_TAG` to the commit SHA (`github.sha`) on each deploy.

## Branch strategy

- **`develop`** → QA/staging images (`:staging`) and staging deploy.
- **`main`** → production images (`:latest`) and production deploy.

Create `develop` if it does not exist: `git checkout -b develop && git push -u origin develop`.

## Manual deploy

```bash
ssh user@your-vps
export DOCKERHUB_USER=yourdockerhub
export IMAGE_TAG=abc123fullsha...
cd ~/logistics-crm-deploy
./deploy-remote.sh "$IMAGE_TAG"   # if scripts/deploy-remote.sh is on the server
```

## Images built

- `{DOCKERHUB_USERNAME}/logistics-crm-api` (Rust `crm-api`)
- `{DOCKERHUB_USERNAME}/logistics-crm-portal-api` (Rust `portal-api`)
- `{DOCKERHUB_USERNAME}/logistics-crm-web`
- `{DOCKERHUB_USERNAME}/logistics-crm-weasyprint`

Rust API images are built **sequentially** in one job from a shared multi-bin Dockerfile (`backend-rs/Dockerfile`) so shared crates compile once. Deploy also requires the reusable [`rust-backend`](workflows/rust-backend.yml) workflow to pass (fmt, clippy, tests, migrate).
