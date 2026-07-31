use crate::state::AppState;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use lcm_auth::{decode_token, extract_access_token, UserRow};
use lcm_domain::ClientListItem;
use lcm_tenant::RequestTenant;
use serde::Deserialize;
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/clients", get(list_clients))
        .route("/api/clients/{id}", get(get_client))
}

#[derive(Debug, Deserialize)]
pub struct ListQuery {
    pub limit: Option<i64>,
    #[allow(dead_code)]
    pub cursor: Option<String>,
}

async fn require_staff(
    state: &AppState,
    headers: &HeaderMap,
    jar: &CookieJar,
) -> Result<UserRow, (StatusCode, Json<serde_json::Value>)> {
    let token = extract_access_token(headers, jar).ok_or((
        StatusCode::UNAUTHORIZED,
        Json(json!({"detail": "Not authenticated"})),
    ))?;
    let claims = decode_token(&state.auth, &token).map_err(|_| {
        (
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail": "Invalid token"})),
        )
    })?;
    if claims.typ != "access" {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail": "Invalid token"})),
        ));
    }
    let user: UserRow = sqlx::query_as(
        r#"
        SELECT id, tenant_id, email, name, role, hashed_password,
               COALESCE(is_super_user, false) AS is_super_user,
               COALESCE(is_platform_admin, false) AS is_platform_admin,
               client_id, COALESCE(must_change_password, false) AS must_change_password
        FROM users WHERE id = $1
        "#,
    )
    .bind(&claims.sub)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten()
    .ok_or((
        StatusCode::UNAUTHORIZED,
        Json(json!({"detail": "User not found"})),
    ))?;
    if user.role == "client_portal" {
        return Err((
            StatusCode::FORBIDDEN,
            Json(json!({"detail": "Staff only"})),
        ));
    }
    Ok(user)
}

async fn resolve_tenant_id(state: &AppState, slug: &str) -> Option<String> {
    let row: Option<(String,)> =
        sqlx::query_as("SELECT id FROM tenants WHERE lower(slug) = lower($1) LIMIT 1")
            .bind(slug)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
    row.map(|(id,)| id)
}

#[utoipa::path(get, path = "/api/clients", tag = "clients", responses((status = 200)))]
pub async fn list_clients(
    State(state): State<AppState>,
    tenant: RequestTenant,
    jar: CookieJar,
    headers: HeaderMap,
    Query(q): Query<ListQuery>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let tid = resolve_tenant_id(&state, &tenant.slug)
        .await
        .unwrap_or(user.tenant_id.clone());
    let limit = q.limit.unwrap_or(50).clamp(1, 200);

    // Prefer JSON document view when present; fall back to base table.
    let rows = sqlx::query_as::<_, (String, serde_json::Value)>(
        r#"
        SELECT id, data FROM v_clients
        WHERE (data->>'tenantId') = $1 OR id IN (SELECT id FROM clients WHERE tenant_id = $1)
        ORDER BY id DESC
        LIMIT $2
        "#,
    )
    .bind(&tid)
    .bind(limit)
    .fetch_all(&state.db)
    .await;

    match rows {
        Ok(list) => {
            let items: Vec<ClientListItem> = list
                .into_iter()
                .map(|(id, data)| ClientListItem { id, data })
                .collect();
            Json(json!({"items": items, "hasMore": items.len() as i64 >= limit})).into_response()
        }
        Err(_) => {
            // Fallback without view
            let fallback = sqlx::query_as::<_, (String,)>(
                "SELECT id FROM clients WHERE tenant_id = $1 ORDER BY created_at DESC NULLS LAST LIMIT $2",
            )
            .bind(&tid)
            .bind(limit)
            .fetch_all(&state.db)
            .await
            .unwrap_or_default();
            let items: Vec<_> = fallback
                .into_iter()
                .map(|(id,)| json!({"id": id, "data": {}}))
                .collect();
            Json(json!({"items": items})).into_response()
        }
    }
}

#[utoipa::path(get, path = "/api/clients/{id}", tag = "clients", responses((status = 200)))]
pub async fn get_client(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let row = sqlx::query_as::<_, (String, serde_json::Value)>(
        "SELECT id, data FROM v_clients WHERE id = $1 LIMIT 1",
    )
    .bind(&id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    if let Some((id, data)) = row {
        return Json(json!({"id": id, "data": data})).into_response();
    }
    let exists: Option<(String,)> =
        sqlx::query_as("SELECT id FROM clients WHERE id = $1 AND tenant_id = $2")
            .bind(&id)
            .bind(&user.tenant_id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
    if exists.is_some() {
        return Json(json!({"id": id, "data": {}})).into_response();
    }
    (
        StatusCode::NOT_FOUND,
        Json(json!({"detail": "Client not found"})),
    )
        .into_response()
}
