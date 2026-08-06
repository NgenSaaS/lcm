use crate::state::AppState;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use lcm_domain::{HealthResponse, ReadyResponse};
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/health", get(health))
        .route("/api/health/ready", get(ready))
        .route("/metrics", get(metrics))
}

#[utoipa::path(
    get,
    path = "/api/health",
    tag = "health",
    responses((status = 200, body = HealthResponse))
)]
pub async fn health(State(state): State<AppState>) -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok".into(),
        version: state.app_version.clone(),
        git_sha: state.git_sha.chars().take(40).collect(),
        environment: state.environment.clone(),
    })
}

#[utoipa::path(
    get,
    path = "/api/health/ready",
    tag = "health",
    responses((status = 200, body = ReadyResponse), (status = 503, body = ReadyResponse))
)]
pub async fn ready(State(state): State<AppState>) -> impl IntoResponse {
    let mut checks = serde_json::Map::new();
    let mut ok = true;

    match lcm_db::ping(&state.db).await {
        Ok(()) => checks.insert("postgres".into(), json!("ok")),
        Err(e) => {
            ok = false;
            checks.insert("postgres".into(), json!(format!("error:{e}")))
        }
    };

    if let Some(mut redis) = state.redis.clone() {
        match redis::cmd("PING").query_async::<String>(&mut redis).await {
            Ok(_) => {
                checks.insert("redis".into(), json!("ok"));
            }
            Err(e) => {
                ok = false;
                checks.insert("redis".into(), json!(format!("error:{e}")));
            }
        }
    } else {
        checks.insert("redis".into(), json!("skipped"));
    }

    checks.insert(
        "kafka".into(),
        if std::env::var("REDIS_URL")
            .ok()
            .filter(|s| !s.is_empty())
            .is_some()
            || std::env::var("KAFKA_BROKERS")
                .ok()
                .filter(|s| !s.is_empty())
                .is_some()
        {
            json!("ok")
        } else {
            json!("degraded:local-bus-only")
        },
    );

    let body = ReadyResponse {
        status: if ok { "ready" } else { "not_ready" }.into(),
        checks: json!(checks),
        version: state.app_version.clone(),
        git_sha: state.git_sha.chars().take(40).collect(),
        environment: state.environment.clone(),
    };
    let status = if ok {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    };
    (status, Json(body))
}

async fn metrics() -> impl IntoResponse {
    let body = crate::metrics_render();
    (
        StatusCode::OK,
        [(
            axum::http::header::CONTENT_TYPE,
            "text/plain; version=0.0.4",
        )],
        body,
    )
}
