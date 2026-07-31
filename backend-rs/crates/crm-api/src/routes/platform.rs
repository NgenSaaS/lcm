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
    Router::new().route(
        "/api/platform/tenants",
        get(list_tenants).post(provision_tenant_stub),
    )
}

async fn provision_tenant_stub() -> impl IntoResponse {
    (
        StatusCode::NOT_IMPLEMENTED,
        Json(json!({
            "detail": "Tenant provision stays on one-shot demo-seed / SQL until Rust provisioner lands"
        })),
    )
}

#[utoipa::path(get, path = "/api/platform/tenants", tag = "platform", responses((status = 200)))]
pub async fn list_tenants(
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
    let admin: Option<(bool,)> =
        sqlx::query_as("SELECT COALESCE(is_platform_admin,false) FROM users WHERE id = $1")
            .bind(&claims.sub)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
    if !admin.map(|(v,)| v).unwrap_or(false) {
        return (StatusCode::FORBIDDEN, Json(json!({"detail":"Platform admin required"}))).into_response();
    }
    let rows = sqlx::query_as::<_, (String, String, Option<String>)>(
        "SELECT id, slug, name FROM tenants ORDER BY created_at DESC NULLS LAST LIMIT 200",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    Json(json!({
        "items": rows.into_iter().map(|(id, slug, name)| json!({
            "id": id, "slug": slug, "name": name
        })).collect::<Vec<_>>()
    }))
    .into_response()
}
