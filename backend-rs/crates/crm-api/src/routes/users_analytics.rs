use crate::routes::staff::{require_staff, user_out};
use crate::state::AppState;
use axum::extract::State;
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/users", get(list_users))
        .route("/api/analytics/dashboard", get(dashboard))
}

pub async fn list_users(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let rows: Vec<lcm_auth::UserRow> = sqlx::query_as(
        r#"
        SELECT id, tenant_id, email, name, role, hashed_password,
               COALESCE(is_super_user,false) AS is_super_user,
               COALESCE(is_platform_admin,false) AS is_platform_admin,
               client_id, COALESCE(must_change_password,false) AS must_change_password
        FROM users WHERE tenant_id = $1 ORDER BY email LIMIT 200
        "#,
    )
    .bind(&user.tenant_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    Json(json!({
        "items": rows.iter().map(user_out).collect::<Vec<_>>(),
        "hasMore": false
    }))
    .into_response()
}

pub async fn dashboard(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let tid = &user.tenant_id;
    let clients: i64 = sqlx::query_scalar("SELECT COUNT(*)::bigint FROM clients WHERE tenant_id = $1")
        .bind(tid)
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);
    let enquiries: i64 =
        sqlx::query_scalar("SELECT COUNT(*)::bigint FROM enquiries WHERE tenant_id = $1")
            .bind(tid)
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);
    let quotations: i64 =
        sqlx::query_scalar("SELECT COUNT(*)::bigint FROM quotations WHERE tenant_id = $1")
            .bind(tid)
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);
    let invoices: i64 =
        sqlx::query_scalar("SELECT COUNT(*)::bigint FROM invoices WHERE tenant_id = $1")
            .bind(tid)
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);
    Json(json!({
        "counts": {
            "clients": clients,
            "enquiries": enquiries,
            "quotations": quotations,
            "invoices": invoices
        },
        "recent": []
    }))
    .into_response()
}
