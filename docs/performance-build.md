# Rust / Docker build performance

Local prod-posture (`lcm-prod`) previously spent **≥25 minutes** on `docker compose … up --build` because each Rust service (`crm-api`, `portal-api`, workers, seed) ran a separate `cargo build --release` with no dependency cache.

## What changed (2026-08-01)

| Change | Location |
|--------|----------|
| Single multi-bin builder + BuildKit cargo cache mounts | [`backend-rs/Dockerfile`](../backend-rs/Dockerfile) |
| Slim build context | [`backend-rs/.dockerignore`](../backend-rs/.dockerignore) |
| Shared GHA cache scope for api + portal; sequential CD builds | [`.github/workflows/ci-cd.yml`](../.github/workflows/ci-cd.yml) |
| `Swatinem/rust-cache` + `cargo-audit` via install-action | [`.github/workflows/rust-backend.yml`](../.github/workflows/rust-backend.yml) |
| Rust workflow required before image push / deploy | `ci-cd.yml` → `uses: rust-backend.yml` |

Runtime images still differ only by `BIN=…`. The builder stage always compiles:

`crm-api`, `portal-api`, `worker-bulk-import`, `worker-accounting`, `worker-webhooks`, `lcm-seed`

## How to build locally

```powershell
$env:DOCKER_BUILDKIT = "1"
$env:COMPOSE_DOCKER_CLI_BUILD = "1"
docker compose -f docker-compose.prod.yml -f docker-compose.prod.local.yml `
  --env-file .env.prod.local -p lcm-prod up --build -d
```

API/UI-only iteration (still one shared Rust compile for services you request):

```powershell
docker compose -f docker-compose.prod.yml -f docker-compose.prod.local.yml `
  --env-file .env.prod.local -p lcm-prod up --build -d api portal-api web
```

Day-to-day Rust development: prefer host `cargo run -p crm-api` (or `cargo watch`) instead of Compose `--build`.

## Timing targets and measurements

| Scenario | Baseline (pre-change) | Target | Measured (2026-08-01) |
|----------|----------------------|--------|------------------------|
| Cold multi-bin `docker build` (`BIN=crm-api`, all 6 bins) | ≥25 min for N× compose builds | ≤15 min | **~6.4 min** (385 s; cargo 5m 10s) |
| Warm BIN-only rebuild (builder + apt CACHED) | High (often full recompile per BIN) | ≤2 min | **~7 s** (`BIN=portal-api`) |
| One `.rs` change after warm cache | ~full N× | ≤5 min (one rebuild) | Re-measure on next source edit |
| `rust-backend.yml` PR | Uncached cold cargo | ≤8–12 min typical | Cache enabled; first run cold |
| `ci-cd` Docker api + portal | 2× parallel compile | ~1× compile | Sequential job + shared `backend-rs-multibin` scope |

### Measurement notes (2026-08-01)

| Scenario | Result |
|----------|--------|
| Cold `docker build … BIN=crm-api` (multi-bin release, all 6 bins) | **385 s (~6.4 min)** — cargo release finished in 5m 10s |
| Warm `BIN=portal-api` after ARG-below-apt fix (builder + apt CACHED) | **~7 s** |

- **Baseline:** operator-reported local prod-posture ≥25 min from 4–5 independent `--release` Docker builds.
- **vs target:** cold single multi-bin compile **well under ≤15 min**; N services after first build are layer hits instead of N× cargo.
- Full `lcm-prod up --build` also builds web + weasyprint; Rust is no longer the 25-minute bottleneck.
- **GHA history:** `gh` not authenticated here; confirm post-merge `build-and-push-rust` / `rust-backend` durations in Actions UI.

```powershell
$env:DOCKER_BUILDKIT = "1"
Measure-Command {
  docker build -f backend-rs/Dockerfile --build-arg BIN=crm-api -t lcm-crm-api:perf backend-rs
}
Measure-Command {
  docker build -f backend-rs/Dockerfile --build-arg BIN=portal-api -t lcm-portal-api:perf backend-rs
}
```


## Related

- Runtime/API performance (pooling, Redis, k6): [`performance.md`](performance.md)
- Local prod-posture runbook: [`demo-verification-tenants.md`](demo-verification-tenants.md)
