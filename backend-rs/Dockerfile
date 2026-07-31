# Multi-stage build for crm-api / portal-api / workers / lcm-migrate
ARG BIN=crm-api

FROM rust:1.88-bookworm AS builder
ARG BIN
WORKDIR /app
COPY Cargo.toml Cargo.lock* ./
COPY crates ./crates
COPY migrations ./migrations
RUN cargo build --release -p ${BIN}

FROM debian:bookworm-slim
ARG BIN
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libssl3 curl \
    && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/target/release/${BIN} /usr/local/bin/app
ENV PORT=8080
EXPOSE 8080
CMD ["/usr/local/bin/app"]
