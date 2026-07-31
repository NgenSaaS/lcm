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
    Router::new().route("/api/shipments", get(list_shipments))
}

#[derive(Deserialize)]
pub struct ListQuery {
    pub limit: Option<i64>,
}

#[utoipa::path(get, path = "/api/shipments", tag = "shipments", responses((status = 200)))]
pub async fn list_shipments(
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
    let rows = sqlx::query_as::<_, (String, Option<String>, Option<String>)>(
        r#"
        SELECT s.id, s.tracking_public_id, s.status
        FROM shipments s
        WHERE s.tenant_id = $1
        ORDER BY s.created_at DESC NULLS LAST
        LIMIT $2
        "#,
    )
    .bind(&tenant_id)
    .bind(limit)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    Json(json!({
        "items": rows.into_iter().map(|(id, tracking_public_id, status)| json!({
            "id": id,
            "trackingPublicId": tracking_public_id,
            "status": status
        })).collect::<Vec<_>>()
    }))
    .into_response()
}
