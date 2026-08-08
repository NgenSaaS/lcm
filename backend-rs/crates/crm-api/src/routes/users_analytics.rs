use crate::routes::staff::{require_staff, user_out};
use crate::state::AppState;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use serde::Deserialize;
use serde_json::{json, Value};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/users", get(list_users).post(create_user))
        .route(
            "/api/users/{id}",
            get(get_user).put(update_user).delete(delete_user),
        )
        .route("/api/analytics/dashboard", get(dashboard))
}

fn require_admin_like(user: &lcm_auth::UserRow) -> Result<(), (StatusCode, Json<Value>)> {
    let ok =
        user.role == "admin" || user.role == "boss" || user.is_super_user || user.is_platform_admin;
    if ok {
        Ok(())
    } else {
        Err((StatusCode::FORBIDDEN, Json(json!({"detail": "Admin only"}))))
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserWriteBody {
    pub id: Option<String>,
    pub email: Option<String>,
    pub name: Option<String>,
    pub role: Option<String>,
    pub password: Option<String>,
    pub avatar_url: Option<String>,
    #[allow(dead_code)]
    pub client_id: Option<String>,
    pub is_super_user: Option<bool>,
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
        SELECT id, COALESCE(tenant_id, '') AS tenant_id, email, name, role, hashed_password,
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

pub async fn get_user(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let actor = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if let Err(e) = require_admin_like(&actor) {
        return e.into_response();
    }
    let row: Option<lcm_auth::UserRow> = sqlx::query_as(
        r#"
        SELECT id, COALESCE(tenant_id, '') AS tenant_id, email, name, role, hashed_password,
               COALESCE(is_super_user,false) AS is_super_user,
               COALESCE(is_platform_admin,false) AS is_platform_admin,
               client_id, COALESCE(must_change_password,false) AS must_change_password
        FROM users WHERE id = $1 AND tenant_id = $2
        "#,
    )
    .bind(&id)
    .bind(&actor.tenant_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    match row {
        Some(u) => Json(user_out(&u)).into_response(),
        None => (StatusCode::NOT_FOUND, Json(json!({"detail":"Not found"}))).into_response(),
    }
}

pub async fn create_user(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<UserWriteBody>,
) -> impl IntoResponse {
    let actor = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if let Err(e) = require_admin_like(&actor) {
        return e.into_response();
    }
    let role = body.role.as_deref().unwrap_or("sales").trim().to_string();
    if role.eq_ignore_ascii_case("client_portal") {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({
                "detail": "Client portal accounts are created automatically when a client is added"
            })),
        )
            .into_response();
    }
    let email = body.email.as_deref().unwrap_or("").trim().to_lowercase();
    let name = body.name.as_deref().unwrap_or("").trim().to_string();
    if email.is_empty() || name.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "email and name are required"})),
        )
            .into_response();
    }
    let password = body.password.as_deref().unwrap_or("").trim();
    if password.len() < 8 {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "Password must be at least 8 characters"})),
        )
            .into_response();
    }
    let hash = match lcm_auth::hash_password(password) {
        Ok(h) => h,
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail": format!("password hash failed: {e}")})),
            )
                .into_response();
        }
    };
    let id = body
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("u_{}", uuid::Uuid::new_v4().simple()));
    let is_super = body.is_super_user.unwrap_or(false) && role == "admin";
    let avatar = body
        .avatar_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let res = sqlx::query(
        r#"INSERT INTO users (
            id, tenant_id, email, name, role, hashed_password, client_id,
            must_change_password, is_super_user, is_platform_admin, avatar_url, created_at
        ) VALUES (
            $1, $2, $3, $4, $5, $6, NULL,
            false, $7, false, $8, NOW()
        )"#,
    )
    .bind(&id)
    .bind(&actor.tenant_id)
    .bind(&email)
    .bind(&name)
    .bind(&role)
    .bind(&hash)
    .bind(is_super)
    .bind(avatar)
    .execute(&state.db)
    .await;

    match res {
        Ok(_) => {
            let row: Option<lcm_auth::UserRow> = sqlx::query_as(
                r#"
                SELECT id, COALESCE(tenant_id, '') AS tenant_id, email, name, role, hashed_password,
                       COALESCE(is_super_user,false) AS is_super_user,
                       COALESCE(is_platform_admin,false) AS is_platform_admin,
                       client_id, COALESCE(must_change_password,false) AS must_change_password
                FROM users WHERE id = $1 AND tenant_id = $2
                "#,
            )
            .bind(&id)
            .bind(&actor.tenant_id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
            (
                StatusCode::CREATED,
                Json(row.as_ref().map(user_out).unwrap_or_else(|| {
                    json!({
                        "id": id,
                        "email": email,
                        "name": name,
                        "role": role,
                        "isSuperUser": is_super,
                    })
                })),
            )
                .into_response()
        }
        Err(e) => {
            let msg = e.to_string();
            let code = if msg.contains("duplicate") || msg.contains("unique") {
                StatusCode::CONFLICT
            } else {
                StatusCode::BAD_REQUEST
            };
            (code, Json(json!({"detail": msg}))).into_response()
        }
    }
}

pub async fn update_user(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<UserWriteBody>,
) -> impl IntoResponse {
    let actor = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if let Err(e) = require_admin_like(&actor) {
        return e.into_response();
    }

    let existing: Option<(String, String)> =
        sqlx::query_as("SELECT role, email FROM users WHERE id = $1 AND tenant_id = $2")
            .bind(&id)
            .bind(&actor.tenant_id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
    let Some((cur_role, _)) = existing else {
        return (StatusCode::NOT_FOUND, Json(json!({"detail":"Not found"}))).into_response();
    };

    if cur_role == "client_portal" {
        // Portal: name + optional password only
        let mut hash: Option<String> = None;
        if let Some(pw) = body
            .password
            .as_deref()
            .map(str::trim)
            .filter(|s| s.len() >= 8)
        {
            match lcm_auth::hash_password(pw) {
                Ok(h) => hash = Some(h),
                Err(e) => {
                    return (
                        StatusCode::INTERNAL_SERVER_ERROR,
                        Json(json!({"detail": e.to_string()})),
                    )
                        .into_response();
                }
            }
        }
        let n = sqlx::query(
            r#"UPDATE users SET
                name = COALESCE($3, name),
                avatar_url = COALESCE($4, avatar_url),
                hashed_password = COALESCE($5, hashed_password)
               WHERE id = $1 AND tenant_id = $2"#,
        )
        .bind(&id)
        .bind(&actor.tenant_id)
        .bind(
            body.name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty()),
        )
        .bind(
            body.avatar_url
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty()),
        )
        .bind(&hash)
        .execute(&state.db)
        .await
        .map(|r| r.rows_affected())
        .unwrap_or(0);
        if n == 0 {
            return (StatusCode::NOT_FOUND, Json(json!({"detail":"Not found"}))).into_response();
        }
    } else {
        let role = body
            .role
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        if role
            .map(|r| r.eq_ignore_ascii_case("client_portal"))
            .unwrap_or(false)
        {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({
                    "detail": "Client portal accounts are created automatically when a client is added"
                })),
            )
                .into_response();
        }
        let mut hash: Option<String> = None;
        if let Some(pw) = body
            .password
            .as_deref()
            .map(str::trim)
            .filter(|s| s.len() >= 8)
        {
            match lcm_auth::hash_password(pw) {
                Ok(h) => hash = Some(h),
                Err(e) => {
                    return (
                        StatusCode::INTERNAL_SERVER_ERROR,
                        Json(json!({"detail": e.to_string()})),
                    )
                        .into_response();
                }
            }
        }
        let email = body
            .email
            .as_deref()
            .map(|s| s.trim().to_lowercase())
            .filter(|s| !s.is_empty());
        let is_super = if role.unwrap_or(&cur_role) == "admin" {
            body.is_super_user
        } else {
            Some(false)
        };
        let n = sqlx::query(
            r#"UPDATE users SET
                email = COALESCE($3, email),
                name = COALESCE($4, name),
                role = COALESCE($5, role),
                hashed_password = COALESCE($6, hashed_password),
                is_super_user = COALESCE($7, is_super_user),
                avatar_url = COALESCE($8, avatar_url)
               WHERE id = $1 AND tenant_id = $2"#,
        )
        .bind(&id)
        .bind(&actor.tenant_id)
        .bind(&email)
        .bind(
            body.name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty()),
        )
        .bind(role)
        .bind(&hash)
        .bind(is_super)
        .bind(
            body.avatar_url
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty()),
        )
        .execute(&state.db)
        .await
        .map(|r| r.rows_affected())
        .unwrap_or(0);
        if n == 0 {
            return (StatusCode::NOT_FOUND, Json(json!({"detail":"Not found"}))).into_response();
        }
    }

    let row: Option<lcm_auth::UserRow> = sqlx::query_as(
        r#"
        SELECT id, COALESCE(tenant_id, '') AS tenant_id, email, name, role, hashed_password,
               COALESCE(is_super_user,false) AS is_super_user,
               COALESCE(is_platform_admin,false) AS is_platform_admin,
               client_id, COALESCE(must_change_password,false) AS must_change_password
        FROM users WHERE id = $1 AND tenant_id = $2
        "#,
    )
    .bind(&id)
    .bind(&actor.tenant_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    match row {
        Some(u) => Json(user_out(&u)).into_response(),
        None => Json(json!({"id": id, "ok": true})).into_response(),
    }
}

pub async fn delete_user(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let actor = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if let Err(e) = require_admin_like(&actor) {
        return e.into_response();
    }
    if id == actor.id {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "Cannot delete yourself"})),
        )
            .into_response();
    }
    let n = sqlx::query("DELETE FROM users WHERE id = $1 AND tenant_id = $2")
        .bind(&id)
        .bind(&actor.tenant_id)
        .execute(&state.db)
        .await
        .map(|r| r.rows_affected())
        .unwrap_or(0);
    if n == 0 {
        return (StatusCode::NOT_FOUND, Json(json!({"detail":"Not found"}))).into_response();
    }
    StatusCode::NO_CONTENT.into_response()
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
    let clients: i64 =
        sqlx::query_scalar("SELECT COUNT(*)::bigint FROM clients WHERE tenant_id = $1")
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
