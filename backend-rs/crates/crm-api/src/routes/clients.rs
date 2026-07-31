use crate::routes::json_util::flatten_view;
use crate::state::AppState;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use lcm_auth::{decode_token, extract_access_token, UserRow};
use lcm_tenant::RequestTenant;
use serde::Deserialize;
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/clients", get(list_clients).post(create_client))
        .route(
            "/api/clients/{id}",
            get(get_client).put(update_client).delete(delete_client),
        )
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
            let items: Vec<_> = list
                .into_iter()
                .map(|(id, data)| flatten_view(&id, data))
                .collect();
            Json(json!({"items": items, "hasMore": items.len() as i64 >= limit, "total": null})).into_response()
        }
        Err(_) => {
            // Fallback without view — build flat camelCase from base table
            let fallback = sqlx::query_as::<
                _,
                (
                    String,
                    Option<String>,
                    Option<String>,
                    Option<String>,
                    Option<String>,
                    Option<String>,
                ),
            >(
                r#"SELECT id, client_name, company_name, email, phone, status
                   FROM clients WHERE tenant_id = $1
                   ORDER BY created_at DESC NULLS LAST LIMIT $2"#,
            )
            .bind(&tid)
            .bind(limit)
            .fetch_all(&state.db)
            .await
            .unwrap_or_default();
            let items: Vec<_> = fallback
                .into_iter()
                .map(|(id, name, company, email, phone, status)| {
                    json!({
                        "id": id,
                        "clientName": name,
                        "companyName": company,
                        "email": email,
                        "phone": phone,
                        "status": status.unwrap_or_else(|| "Active".into()),
                    })
                })
                .collect();
            Json(json!({"items": items, "hasMore": false})).into_response()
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
        return Json(flatten_view(&id, data)).into_response();
    }
    let exists: Option<(
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
    )> = sqlx::query_as(
        r#"SELECT id, client_name, company_name, email, phone, status
           FROM clients WHERE id = $1 AND tenant_id = $2"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    if let Some((id, name, company, email, phone, status)) = exists {
        return Json(json!({
            "id": id,
            "clientName": name,
            "companyName": company,
            "email": email,
            "phone": phone,
            "status": status.unwrap_or_else(|| "Active".into()),
        }))
        .into_response();
    }
    (
        StatusCode::NOT_FOUND,
        Json(json!({"detail": "Client not found"})),
    )
        .into_response()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateClientBody {
    pub name: Option<String>,
    pub data: Option<serde_json::Value>,
}

#[utoipa::path(post, path = "/api/clients", tag = "clients", responses((status = 201)))]
pub async fn create_client(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<CreateClientBody>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let id = format!("c_{}", uuid::Uuid::new_v4().simple());
    let name = body
        .name
        .or_else(|| {
            body.data
                .as_ref()
                .and_then(|d| d.get("name").or_else(|| d.get("clientName")))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
        })
        .unwrap_or_else(|| "New client".into());
    let email = body
        .data
        .as_ref()
        .and_then(|d| d.get("email"))
        .and_then(|v| v.as_str())
        .unwrap_or("unknown@example.com")
        .to_string();
    let phone = body
        .data
        .as_ref()
        .and_then(|d| d.get("phone"))
        .and_then(|v| v.as_str())
        .unwrap_or("-")
        .to_string();

    let mut tx = match state.db.begin().await {
        Ok(tx) => tx,
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail": e.to_string()})),
            )
                .into_response();
        }
    };
    if let Err(e) = lcm_db::apply_rls_session(&mut tx, &user.tenant_id).await {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }
    let res = sqlx::query(
        "INSERT INTO clients (id, tenant_id, client_name, email, phone, status, created_at) VALUES ($1, $2, $3, $4, $5, 'Active', NOW())",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&name)
    .bind(&email)
    .bind(&phone)
    .execute(&mut *tx)
    .await;

    match res {
        Ok(_) => {
            let _ = tx.commit().await;
            metrics::counter!("http_requests_total", "route" => "clients_create").increment(1);
            // Invalidate list cache
            if let Some(mut redis) = state.redis.clone() {
                let key = format!("list:clients:{}", user.tenant_id);
                let _: Result<(), _> = redis::cmd("DEL").arg(&key).query_async(&mut redis).await;
            }
            let data = body.data.unwrap_or_else(|| {
                json!({
                    "clientName": name,
                    "email": email,
                    "phone": phone,
                    "status": "Active"
                })
            });
            (
                StatusCode::CREATED,
                Json(flatten_view(&id, data)),
            )
                .into_response()
        }
        Err(e) => {
            let _ = tx.rollback().await;
            (
                StatusCode::BAD_REQUEST,
                Json(json!({"detail": e.to_string()})),
            )
                .into_response()
        }
    }
}

pub async fn update_client(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<CreateClientBody>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let name = body.name.as_deref();
    let n = sqlx::query(
        "UPDATE clients SET client_name = COALESCE($3, client_name) WHERE id = $1 AND tenant_id = $2",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(name)
    .execute(&state.db)
    .await
    .map(|r| r.rows_affected())
    .unwrap_or(0);
    if n == 0 {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail": "Client not found"})),
        )
            .into_response();
    }
    Json(json!({"id": id, "ok": true})).into_response()
}

pub async fn delete_client(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let n = sqlx::query("DELETE FROM clients WHERE id = $1 AND tenant_id = $2")
        .bind(&id)
        .bind(&user.tenant_id)
        .execute(&state.db)
        .await
        .map(|r| r.rows_affected())
        .unwrap_or(0);
    if n == 0 {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail": "Client not found"})),
        )
            .into_response();
    }
    StatusCode::NO_CONTENT.into_response()
}

