//! Compatibility stubs for deferred modules.

use crate::routes::staff::require_staff;
use crate::state::AppState;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/email-templates", get(empty_items))
        .route("/api/reports", get(empty_items))
        .route("/api/integrations/carriers", get(empty_items))
        .route("/api/compliance/controls", get(empty_items))
        .route("/api/integrations/customs/jobs", get(empty_items))
        .route("/api/public/signup", post(not_implemented))
        .route(
            "/api/settings/webhooks",
            get(empty_items).post(not_implemented),
        )
        .route("/api/settings/webhooks/{id}", delete(not_implemented))
}

async fn empty_items(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    if let Err(e) = require_staff(&state, &headers, &jar).await {
        return e.into_response();
    }
    Json(json!({"items": []})).into_response()
}

async fn not_implemented() -> impl IntoResponse {
    (
        StatusCode::NOT_IMPLEMENTED,
        Json(json!({"detail": "Not yet implemented in Rust"})),
    )
}

#[allow(dead_code)]
async fn _path_ok(Path(id): Path<String>) -> impl IntoResponse {
    Json(json!({"id": id}))
}
