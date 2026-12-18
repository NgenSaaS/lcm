# syntax=docker/dockerfile:1
# Multi-stage build for crm-api / portal-api / workers / lcm-seed.
# One builder compiles all bins once; runtime images only differ by ARG BIN
# (declared only in the final stage so BIN changes never invalidate the builder).
# Requires BuildKit (DOCKER_BUILDKIT=1) for cargo cache mounts.

FROM rust:1.88-bookworm AS builder
WORKDIR /app

COPY Cargo.toml Cargo.lock* ./
COPY crates ./crates
COPY migrations ./migrations
COPY schema ./schema

# Cache mounts keep registry + target across rebuilds. Copy artifacts to /out
# because /app/target lives only in the cache mount and is not in the image layer.
RUN --mount=type=cache,target=/usr/local/cargo/registry,sharing=locked \
    --mount=type=cache,target=/usr/local/cargo/git,sharing=locked \
    --mount=type=cache,target=/app/target,sharing=locked \
    cargo build --release \
      -p crm-api \
      -p portal-api \
      -p worker-bulk-import \
      -p worker-accounting \
      -p worker-webhooks \
      -p worker-doc-extract \
      -p worker-inbound \
      -p worker-auto-approve \
      -p lead-ingest \
      -p lcm-seed \
      -p lcm-migrate \
    && mkdir -p /out \
    && cp /app/target/release/crm-api \
          /app/target/release/portal-api \
          /app/target/release/worker-bulk-import \
          /app/target/release/worker-accounting \
          /app/target/release/worker-webhooks \
          /app/target/release/worker-doc-extract \
          /app/target/release/worker-inbound \
          /app/target/release/worker-auto-approve \
          /app/target/release/lead-ingest \
          /app/target/release/lcm-seed \
          /app/target/release/lcm-migrate \
          /out/

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libssl3 curl poppler-utils \
    && rm -rf /var/lib/apt/lists/*
# Run as an unprivileged user (uid/gid 10001). Upload directories are created owned by it so
# new named volumes inherit the ownership; existing volumes are fixed by the compose
# `volume-init` one-shot service.
RUN groupadd --system --gid 10001 app \
    && useradd --system --uid 10001 --gid app --home-dir /app --shell /usr/sbin/nologin app \
    && mkdir -p /app/uploads/imports /app/uploads/doc-extract /app/uploads/demo-requests /app/uploads/exports \
    && chown -R app:app /app
# ARG after apt so BIN changes only invalidate the COPY layer.
ARG BIN=crm-api
COPY --from=builder /out/${BIN} /usr/local/bin/app
WORKDIR /app
USER 10001:10001
ENV PORT=8080
EXPOSE 8080
CMD ["/usr/local/bin/app"]
