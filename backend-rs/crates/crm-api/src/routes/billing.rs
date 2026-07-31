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
    Router::new().route("/api/billing/subscription", get(my_subscription))
}

#[utoipa::path(get, path = "/api/billing/subscription", tag = "billing", responses((status = 200)))]
pub async fn my_subscription(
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
    let user: Option<(String,)> = sqlx::query_as("SELECT tenant_id FROM users WHERE id = $1")
        .bind(&claims.sub)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten();
    let Some((tenant_id,)) = user else {
        return (StatusCode::UNAUTHORIZED, Json(json!({"detail":"User not found"}))).into_response();
    };

    let tenant: Option<(Option<String>, Option<chrono::DateTime<chrono::Utc>>, Option<String>)> =
        sqlx::query_as(
            "SELECT mode, expires_at, created_via FROM tenants WHERE id = $1",
        )
        .bind(&tenant_id)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten();

    let sub: Option<(String, String, Option<chrono::DateTime<chrono::Utc>>)> = sqlx::query_as(
        "SELECT plan_code, status, trial_ends_at FROM tenant_subscriptions WHERE tenant_id = $1 LIMIT 1",
    )
    .bind(&tenant_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    let (mode, expires_at, created_via) = tenant.unwrap_or((Some("production".into()), None, None));
    let (plan_code, status, trial_ends_at) = match sub {
        Some(s) => (Some(s.0), Some(s.1), s.2),
        None => (None, None, None),
    };
    let expires = expires_at.or(trial_ends_at);

    Json(json!({
        "subscription": {
            "planCode": plan_code,
            "status": status,
            "trialEndsAt": trial_ends_at,
            "mode": mode.unwrap_or_else(|| "production".into()),
            "expiresAt": expires,
            "createdVia": created_via,
            "features": {},
        }
    }))
    .into_response()
}
