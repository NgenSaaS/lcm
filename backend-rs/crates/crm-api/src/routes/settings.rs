use crate::state::AppState;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use lcm_auth::{decode_token, extract_access_token};
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new().route("/api/settings/ui", get(get_ui_settings))
}

#[utoipa::path(get, path = "/api/settings/ui", tag = "settings", responses((status = 200)))]
pub async fn get_ui_settings(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let Some(token) = extract_access_token(&headers, &jar) else {
        return (StatusCode::UNAUTHORIZED, Json(json!({"detail":"Not authenticated"}))).into_response();
    };
    let Ok(claims) = decode_token(&state.auth, &token) else {
        return (StatusCode::UNAUTHORIZED, Json(json!({"detail":"Invalid token"}))).into_response();
    };
    let tid: Option<(String,)> = sqlx::query_as("SELECT tenant_id FROM users WHERE id = $1")
        .bind(&claims.sub)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten();
    let Some((tenant_id,)) = tid else {
        return (StatusCode::UNAUTHORIZED, Json(json!({"detail":"User not found"}))).into_response();
    };
    let row: Option<(Option<serde_json::Value>,)> =
        sqlx::query_as("SELECT row_to_json(u) FROM ui_settings u WHERE tenant_id = $1")
            .bind(&tenant_id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
    Json(row.and_then(|(v,)| v).unwrap_or(json!({}))).into_response()
}
