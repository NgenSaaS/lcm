use crate::state::AppState;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use lcm_auth::{decode_token, extract_access_token};
use lcm_kafka::{EventPublisher, TOPIC_BULK_IMPORT};
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/import-jobs", get(list_import_jobs))
        .route("/api/import-jobs/enqueue", post(enqueue_import_job))
}

#[utoipa::path(get, path = "/api/import-jobs", tag = "import-jobs", responses((status = 200)))]
pub async fn list_import_jobs(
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
    let rows = sqlx::query_as::<_, (String, Option<String>, Option<String>)>(
        "SELECT id, status::text, entity_type FROM bulk_import_jobs WHERE tenant_id = $1 ORDER BY created_at DESC NULLS LAST LIMIT 50",
    )
    .bind(&tenant_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    Json(json!({
        "items": rows.into_iter().map(|(id, status, entity_type)| json!({
            "id": id, "status": status, "entityType": entity_type
        })).collect::<Vec<_>>()
    }))
    .into_response()
}

pub async fn enqueue_import_job(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<serde_json::Value>,
) -> impl IntoResponse {
    let Some(token) = extract_access_token(&headers, &jar) else {
        return (StatusCode::UNAUTHORIZED, Json(json!({"detail":"Not authenticated"}))).into_response();
    };
    let Ok(claims) = decode_token(&state.auth, &token) else {
        return (StatusCode::UNAUTHORIZED, Json(json!({"detail":"Invalid token"}))).into_response();
    };
    let job_id = body
        .get("jobId")
        .and_then(|v| v.as_str())
        .unwrap_or("unknown");
    if let Err(e) = state
        .kafka
        .publish(
            TOPIC_BULK_IMPORT,
            Some(job_id),
            json!({"jobId": job_id, "actorUserId": claims.sub}),
        )
        .await
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }
    Json(json!({"ok": true, "topic": TOPIC_BULK_IMPORT})).into_response()
}
