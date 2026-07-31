use crate::state::AppState;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use lcm_auth::{decode_token, extract_access_token};
use serde::Deserialize;
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new().route("/api/enquiries", get(list_enquiries))
}

#[derive(Deserialize)]
pub struct ListQuery {
    pub limit: Option<i64>,
}

#[utoipa::path(get, path = "/api/enquiries", tag = "enquiries", responses((status = 200)))]
pub async fn list_enquiries(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Query(q): Query<ListQuery>,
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
    let limit = q.limit.unwrap_or(50).clamp(1, 200);
    let rows = sqlx::query_as::<_, (String, serde_json::Value)>(
        "SELECT id, data FROM v_enquiries WHERE id IN (SELECT id FROM enquiries WHERE tenant_id = $1) ORDER BY id DESC LIMIT $2",
    )
    .bind(&tenant_id)
    .bind(limit)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    Json(json!({"items": rows.into_iter().map(|(id, data)| json!({"id": id, "data": data})).collect::<Vec<_>>()})).into_response()
}
