# Logistics CRM â€” QA & Staging Deployment Guide

**Docker Hub build/push and VPS deployment**

| | |
|---|---|
| **Document version** | 1.0 |
| **Date** | May 2026 |
| **Stack** | Postgres, Redis, WeasyPrint, FastAPI API, nginx (Vite static) |

---

## 1. Overview

This project ships a **production-style Docker stack** (`docker-compose.prod.yml`):

- **postgres** â€” PostgreSQL 16
- **redis** â€” Redis 7 (AOF persistence)
- **weasyprint** â€” PDF rendering sidecar (custom image)
- **api** â€” FastAPI backend (custom image; runs `alembic upgrade head` on start)
- **web** â€” nginx serving the Vite build; proxies `/api/` to the API container

For QA and staging you:

1. **Build and push** three custom images to Docker Hub from your dev machine.
2. **Deploy on a VPS** using Docker Compose with `image:` (pull) instead of `build:`.

Postgres and Redis use official images on the server; only api, web, and weasyprint are pushed to your registry.

---

## 2. Prerequisites

### 2.1 Docker Hub

1. Create a Docker Hub account.
2. Create repositories (or use one namespace with distinct image names):
   - `YOUR_DOCKERHUB/logistics-crm-api`
   - `YOUR_DOCKERHUB/logistics-crm-web`
   - `YOUR_DOCKERHUB/logistics-crm-weasyprint`

### 2.2 VPS / cloud VM

- **OS:** Ubuntu 22.04+ (or similar Linux)
- **RAM:** 2 GB minimum recommended
- **DNS:** Point hostname (e.g. `staging.crm.example.com`) to the server IP
- **Ports:** Open **80** (and **443** if using HTTPS)

### 2.3 Install Docker on the VPS

```bash
sudo apt update && sudo apt install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt update && sudo apt install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
sudo usermod -aG docker $USER
```

Log out and back in so the `docker` group applies.

---

## 3. Build and push images (dev machine)

Run from the **repository root** (e.g. `D:\logistics-crm` on Windows).

### 3.1 PowerShell (Windows)

```powershell
$DOCKER_USER = "YOUR_DOCKERHUB"   # replace with your Docker Hub username
$TAG = "staging"                  # use "qa" for QA, "staging" for staging, or "1.0.0" for releases

docker login

# API (migrations run automatically on container start)
docker build -f backend/Dockerfile -t "${DOCKER_USER}/logistics-crm-api:${TAG}" ./backend
docker push "${DOCKER_USER}/logistics-crm-api:${TAG}"

# Web (same-origin /api via nginx â€” VITE_API_BASE_URL must be empty)
docker build -f Dockerfile.web --build-arg VITE_API_BASE_URL= -t "${DOCKER_USER}/logistics-crm-web:${TAG}" .
docker push "${DOCKER_USER}/logistics-crm-web:${TAG}"

# WeasyPrint PDF sidecar
docker build -f docker/weasyprint_service/Dockerfile -t "${DOCKER_USER}/logistics-crm-weasyprint:${TAG}" ./docker/weasyprint_service
docker push "${DOCKER_USER}/logistics-crm-weasyprint:${TAG}"
```

### 3.2 Bash (Linux / macOS)

```bash
export DOCKER_USER=YOUR_DOCKERHUB
export TAG=staging

docker login

docker build -f backend/Dockerfile -t "${DOCKER_USER}/logistics-crm-api:${TAG}" ./backend
docker push "${DOCKER_USER}/logistics-crm-api:${TAG}"

docker build -f Dockerfile.web --build-arg VITE_API_BASE_URL= -t "${DOCKER_USER}/logistics-crm-web:${TAG}" .
docker push "${DOCKER_USER}/logistics-crm-web:${TAG}"

docker build -f docker/weasyprint_service/Dockerfile -t "${DOCKER_USER}/logistics-crm-weasyprint:${TAG}" ./docker/weasyprint_service
docker push "${DOCKER_USER}/logistics-crm-weasyprint:${TAG}"
```

### 3.3 QA vs staging

Run the same commands twice with different tags:

- `$TAG = "qa"` â€” QA environment
- `$TAG = "staging"` â€” staging environment

Use separate VPS folders (or separate `.env` files) per environment.

### 3.4 Optional: `latest` tag

```powershell
docker tag "${DOCKER_USER}/logistics-crm-api:${TAG}" "${DOCKER_USER}/logistics-crm-api:latest"
docker push "${DOCKER_USER}/logistics-crm-api:latest"
```

Repeat for `web` and `weasyprint` if desired.

---

## 4. Deploy on VPS

### 4.1 Create deploy directory

```bash
mkdir -p ~/logistics-crm-deploy && cd ~/logistics-crm-deploy
```

### 4.2 Create `docker-compose.deploy.yml`

Replace `YOUR_DOCKERHUB` and `staging` with your username and image tag.

```yaml
services:
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: logistics
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: logistics
    volumes:
      - pg_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U logistics -d logistics"]
      interval: 5s
      timeout: 5s
      retries: 10
    restart: unless-stopped

  redis:
    image: redis:7-alpine
    command: redis-server --appendonly yes
    volumes:
      - redis_data:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 3s
      retries: 5
    restart: unless-stopped

  weasyprint:
    image: YOUR_DOCKERHUB/logistics-crm-weasyprint:staging
    expose:
      - "8080"
    healthcheck:
      test: ["CMD", "python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/health').read()"]
      interval: 15s
      timeout: 5s
      retries: 5
      start_period: 30s
    restart: unless-stopped

  api:
    image: YOUR_DOCKERHUB/logistics-crm-api:staging
    environment:
      DATABASE_URL: postgresql+psycopg://logistics:${POSTGRES_PASSWORD}@postgres:5432/logistics
      REDIS_URL: redis://redis:6379/0
      JWT_SECRET: ${JWT_SECRET}
      CORS_ORIGINS: ${CORS_ORIGINS}
      AUTH_ALLOW_EMAIL_ONLY: ${AUTH_ALLOW_EMAIL_ONLY:-false}
      SEED_DEMO_STAFF_USERS: ${SEED_DEMO_STAFF_USERS:-false}
      BREVO_API_KEY: ${BREVO_API_KEY:-}
      PDF_ENGINE: weasyprint
      WEASYPRINT_SERVICE_URL: http://weasyprint:8080
    expose:
      - "8000"
    depends_on:
      postgres:
        condition: service_healthy
      redis:
        condition: service_healthy
      weasyprint:
        condition: service_healthy
    restart: unless-stopped

  web:
    image: YOUR_DOCKERHUB/logistics-crm-web:staging
    ports:
      - "80:80"
    depends_on:
      - api
    restart: unless-stopped

volumes:
  pg_data:
  redis_data:
```

### 4.3 Create `.env` on the server

**Do not commit this file to git.**

```env
POSTGRES_PASSWORD=strong-random-password-here
JWT_SECRET=generate-with-openssl-rand-hex-32
CORS_ORIGINS=https://staging.crm.example.com,http://staging.crm.example.com
AUTH_ALLOW_EMAIL_ONLY=false
SEED_DEMO_STAFF_USERS=false
BREVO_API_KEY=
```

Generate secrets on the VPS:

```bash
openssl rand -hex 32   # JWT_SECRET
openssl rand -hex 16   # POSTGRES_PASSWORD
```

For **QA**, use tag `qa` in compose image lines and set `CORS_ORIGINS` to the QA hostname.

### 4.4 Pull and start

```bash
cd ~/logistics-crm-deploy
docker login
docker compose -f docker-compose.deploy.yml pull
docker compose -f docker-compose.deploy.yml up -d
docker compose -f docker-compose.deploy.yml ps
docker compose -f docker-compose.deploy.yml logs -f api
```

**Verify:** open `http://YOUR_SERVER_IP` or `http://staging.crm.example.com`.
Create the first production admin after the API is healthy:

```bash
docker compose -f docker-compose.deploy.yml exec api \
  env BOOTSTRAP_ADMIN_PASSWORD='replace-with-a-strong-password' \
  python scripts/bootstrap_admin.py --email admin@yourdomain.com --name "Admin User"
```

Production deploys keep `SEED_DEMO_STAFF_USERS=false`; do not enable demo users outside dev/demo environments.

The browser talks to nginx on port 80; nginx proxies `/api/*` to the API container.

### 4.5 Update after a new image push

On your dev machine: build and push with the same or new tag.

On the VPS:

```bash
docker compose -f docker-compose.deploy.yml pull
docker compose -f docker-compose.deploy.yml up -d
```

---

## 5. Deployment checklist

| Item | Action |
|------|--------|
| **Secrets** | Set strong `JWT_SECRET` and `POSTGRES_PASSWORD`; never use dev defaults |
| **Auth** | Use `AUTH_ALLOW_EMAIL_ONLY=false` and `SEED_DEMO_STAFF_USERS=false`; create the first admin with `scripts/bootstrap_admin.py` |
| **CORS** | `CORS_ORIGINS` must include your public URL (scheme + host) |
| **Database** | Volumes `pg_data` and `redis_data` persist data across restarts |
| **Migrations** | API runs `alembic upgrade head` on every container start |
| **Email** | Set `BREVO_API_KEY` when testing quotation emails |
| **TLS** | Add Caddy, nginx, or Certbot in front of port 80 for HTTPS |
| **Firewall** | `sudo ufw allow 80` and `443` if using HTTPS |

---

## 6. Architecture flow

```
[Dev PC]
  docker build (api, web, weasyprint)
  docker push  â†’ Docker Hub (tags: qa | staging)

[VPS]
  .env + docker-compose.deploy.yml
  docker compose pull â†’ up -d

[Browser]
  https://your-domain
       â†“
  nginx (web container) :80
       â”œâ”€ static files (Vite build)
       â””â”€ /api/* â†’ api:8000 â†’ postgres, redis, weasyprint
```

---

## 7. Local production-style test (before VPS)

From repo root, without pushing to Docker Hub:

```bash
docker compose -f docker-compose.prod.yml up --build
```

Open http://localhost â€” same stack as VPS, built locally.

Set `JWT_SECRET` in the environment when testing production-like settings.

---

## 8. Troubleshooting

| Symptom | Check |
|---------|--------|
| 502 / blank API | `docker compose logs api` â€” DB ready? migrations OK? |
| CORS errors in browser | `CORS_ORIGINS` matches exact browser URL (http vs https) |
| PDF generation fails | `weasyprint` healthy; `WEASYPRINT_SERVICE_URL=http://weasyprint:8080` |
| Login fails | Check `AUTH_ALLOW_EMAIL_ONLY`, confirm bootstrap admin was created, and review API logs |
| Cannot pull images | `docker login` on VPS; repo names and tags match build |

---

## 9. Quick command reference

| Step | Command |
|------|---------|
| Login | `docker login` |
| Build API | `docker build -f backend/Dockerfile -t USER/logistics-crm-api:TAG ./backend` |
| Build web | `docker build -f Dockerfile.web --build-arg VITE_API_BASE_URL= -t USER/logistics-crm-web:TAG .` |
| Build weasyprint | `docker build -f docker/weasyprint_service/Dockerfile -t USER/logistics-crm-weasyprint:TAG ./docker/weasyprint_service` |
| Push | `docker push USER/logistics-crm-NAME:TAG` |
| Deploy | `docker compose -f docker-compose.deploy.yml pull && docker compose -f docker-compose.deploy.yml up -d` |

---

*Logistics CRM â€” internal deployment guide*


