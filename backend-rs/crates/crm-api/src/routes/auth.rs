use crate::state::AppState;
use axum::extract::State;
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use lcm_auth::{
    clear_auth_cookie_headers, create_access_token, create_refresh_token, csrf_ok, decode_token,
    denylist_jti, extract_access_token, hash_password, is_jti_denied, new_csrf_token,
    set_auth_cookie_headers, verify_password, UserRow, ACCESS_COOKIE, REFRESH_COOKIE,
};
use lcm_domain::{ErrorBody, LoginRequest, MeResponse, TokenResponse};
use lcm_tenant::RequestTenant;
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/auth/login", post(login))
        .route("/api/auth/me", get(me))
        .route("/api/auth/logout", post(logout))
        .route("/api/auth/refresh", post(refresh))
        .route("/api/auth/change-password", post(change_password))
        .route("/api/auth/sessions", get(list_sessions))
        .route(
            "/api/auth/sessions/{id}",
            axum::routing::delete(revoke_session),
        )
}

#[utoipa::path(
    post,
    path = "/api/auth/login",
    tag = "auth",
    request_body = LoginRequest,
    responses((status = 200, body = TokenResponse), (status = 401, body = ErrorBody))
)]
pub async fn login(
    State(state): State<AppState>,
    tenant: RequestTenant,
    Json(body): Json<LoginRequest>,
) -> impl IntoResponse {
    // MFA completion path (password may be empty)
    if let Some(mfa_token) = body.mfa_token.as_deref().filter(|s| !s.is_empty()) {
        let claims = match decode_token(&state.auth, mfa_token) {
            Ok(c) if c.typ == "mfa_pending" => c,
            _ => {
                return (
                    StatusCode::UNAUTHORIZED,
                    Json(json!({"detail": "Invalid MFA token"})),
                )
                    .into_response();
            }
        };
        let code = body.mfa_code.clone().unwrap_or_default();
        let mfa_scope = format!("mfa:{}", claims.sub);
        if let Some(secs) = crate::login_guard::locked_for(&state, &mfa_scope, "").await {
            return crate::login_guard::locked_response(secs);
        }
        if !crate::routes::mfa::verify_user_mfa(&state.db, &claims.sub, &code).await {
            crate::login_guard::record_failure(&state, &mfa_scope, "").await;
            return (
                StatusCode::UNAUTHORIZED,
                Json(json!({"detail": "Invalid MFA code"})),
            )
                .into_response();
        }
        let user: Option<UserRow> = sqlx::query_as(
            r#"
            SELECT id, COALESCE(tenant_id, '') AS tenant_id, email, name, role, hashed_password,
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
        .flatten();
        let Some(user) = user else {
            return (
                StatusCode::UNAUTHORIZED,
                Json(json!({"detail": "User not found"})),
            )
                .into_response();
        };
        crate::login_guard::clear(&state, &mfa_scope, "").await;
        return issue_tokens(&state, &user).await;
    }

    if body.email.trim().len() < 3 || body.password.is_empty() {
        return (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({"detail": "email and password required"})),
        )
            .into_response();
    }

    let guard_scope = if tenant.platform_mode {
        "platform".to_string()
    } else {
        tenant.slug.clone()
    };
    let guard_email = body.email.trim().to_string();
    if let Some(secs) = crate::login_guard::locked_for(&state, &guard_scope, &guard_email).await {
        return crate::login_guard::locked_response(secs);
    }

    let user: Option<UserRow> = if tenant.platform_mode {
        // Apex / platform.* / admin.* — operators with tenant_id NULL.
        sqlx::query_as(
            r#"
            SELECT id, COALESCE(tenant_id, '') AS tenant_id, email, name, role, hashed_password,
                   COALESCE(is_super_user, false) AS is_super_user,
                   COALESCE(is_platform_admin, false) AS is_platform_admin,
                   client_id, COALESCE(must_change_password, false) AS must_change_password
            FROM users
            WHERE COALESCE(is_platform_admin, false) = true
              AND lower(email) = lower($1)
            LIMIT 1
            "#,
        )
        .bind(body.email.trim())
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten()
    } else {
        let tenant_id: Option<(String,)> =
            sqlx::query_as("SELECT id FROM tenants WHERE lower(slug) = lower($1) LIMIT 1")
                .bind(&tenant.slug)
                .fetch_optional(&state.db)
                .await
                .ok()
                .flatten();

        let Some((tid,)) = tenant_id else {
            crate::login_guard::record_failure(&state, &guard_scope, &guard_email).await;
            return (
                StatusCode::UNAUTHORIZED,
                Json(json!({"detail": "Invalid credentials"})),
            )
                .into_response();
        };

        sqlx::query_as(
            r#"
            SELECT id, COALESCE(tenant_id, '') AS tenant_id, email, name, role, hashed_password,
                   COALESCE(is_super_user, false) AS is_super_user,
                   COALESCE(is_platform_admin, false) AS is_platform_admin,
                   client_id, COALESCE(must_change_password, false) AS must_change_password
            FROM users
            WHERE tenant_id = $1 AND lower(email) = lower($2)
            LIMIT 1
            "#,
        )
        .bind(&tid)
        .bind(body.email.trim())
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten()
    };

    let Some(user) = user else {
        crate::login_guard::record_failure(&state, &guard_scope, &guard_email).await;
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail": "Invalid credentials"})),
        )
            .into_response();
    };

    let hash = user.hashed_password.as_deref().unwrap_or("");
    if !verify_password(&body.password, hash) {
        crate::login_guard::record_failure(&state, &guard_scope, &guard_email).await;
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail": "Invalid credentials"})),
        )
            .into_response();
    }

    // If MFA enabled, either verify code on this request or issue challenge
    if crate::routes::mfa::user_mfa_enabled(&state.db, &user.id).await {
        if let Some(code) = body.mfa_code.as_deref().filter(|s| !s.is_empty()) {
            if !crate::routes::mfa::verify_user_mfa(&state.db, &user.id, code).await {
                crate::login_guard::record_failure(&state, &guard_scope, &guard_email).await;
                return (
                    StatusCode::UNAUTHORIZED,
                    Json(json!({"detail": "Invalid MFA code"})),
                )
                    .into_response();
            }
            crate::login_guard::clear(&state, &guard_scope, &guard_email).await;
            return issue_tokens(&state, &user).await;
        }
        let mfa_tenant = if user.tenant_id.is_empty() {
            None
        } else {
            Some(user.tenant_id.as_str())
        };
        let pending = match lcm_auth::create_mfa_pending_token(&state.auth, &user.id, mfa_tenant) {
            Ok(t) => t,
            Err(_) => {
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(json!({"detail": "token error"})),
                )
                    .into_response();
            }
        };
        return Json(TokenResponse {
            access_token: String::new(),
            token_type: "bearer".into(),
            refresh_token: None,
            must_change_password: user.must_change_password,
            mfa_required: Some(true),
            mfa_token: Some(pending),
        })
        .into_response();
    }

    crate::login_guard::clear(&state, &guard_scope, &guard_email).await;
    issue_tokens(&state, &user).await
}

async fn issue_tokens(state: &AppState, user: &UserRow) -> axum::response::Response {
    let tenant_claim = if user.tenant_id.is_empty() {
        None
    } else {
        Some(user.tenant_id.as_str())
    };
    let access = match create_access_token(&state.auth, &user.id, tenant_claim) {
        Ok(t) => t,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail": "token error"})),
            )
                .into_response();
        }
    };
    let refresh = create_refresh_token(&state.auth, &user.id).ok();
    let csrf = new_csrf_token();

    let payload = TokenResponse {
        access_token: access.clone(),
        token_type: "bearer".into(),
        refresh_token: refresh.clone(),
        must_change_password: user.must_change_password,
        mfa_required: None,
        mfa_token: None,
    };

    let mut response = (StatusCode::OK, Json(payload)).into_response();
    if state.auth.auth_cookie_enabled {
        for (k, v) in set_auth_cookie_headers(&state.auth, &access, &csrf, refresh.as_deref()) {
            if let Ok(name) = axum::http::HeaderName::try_from(k) {
                if let Ok(val) = HeaderValue::from_str(&v) {
                    response.headers_mut().append(name, val);
                }
            }
        }
    }
    response
}

#[utoipa::path(
    get,
    path = "/api/auth/me",
    tag = "auth",
    responses((status = 200, body = MeResponse), (status = 401, body = ErrorBody))
)]
pub async fn me(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let Some(token) = extract_access_token(&headers, &jar) else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail": "Not authenticated"})),
        )
            .into_response();
    };
    let claims = match decode_token(&state.auth, &token) {
        Ok(c) if c.typ == "access" => c,
        _ => {
            return (
                StatusCode::UNAUTHORIZED,
                Json(json!({"detail": "Invalid token"})),
            )
                .into_response();
        }
    };
    let fail_closed = state.environment == "production";
    let mut redis = state.redis.clone();
    match is_jti_denied(&mut redis, &claims.jti, fail_closed).await {
        Ok(true) => {
            return (
                StatusCode::UNAUTHORIZED,
                Json(json!({"detail": "Token revoked"})),
            )
                .into_response();
        }
        Err(_) if fail_closed => {
            return (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(json!({"detail": "Auth dependency unavailable"})),
            )
                .into_response();
        }
        _ => {}
    }

    let impersonation = match crate::routes::impersonation::check_token(&state, &claims).await {
        Ok(i) => i,
        Err(e) => return e.into_response(),
    };

    let user: Option<UserRow> = sqlx::query_as(
        r#"
        SELECT id, COALESCE(tenant_id, '') AS tenant_id, email, name, role, hashed_password,
               COALESCE(is_super_user, false) AS is_super_user,
               COALESCE(is_platform_admin, false) AS is_platform_admin,
               client_id, COALESCE(must_change_password, false) AS must_change_password
        FROM users WHERE id = $1 LIMIT 1
        "#,
    )
    .bind(&claims.sub)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    let Some(user) = user else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail": "User not found"})),
        )
            .into_response();
    };

    let avatar_url: Option<String> =
        sqlx::query_scalar("SELECT avatar_url FROM users WHERE id = $1")
            .bind(&user.id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten()
            .flatten();

    let tenant_slug: Option<String> = if user.tenant_id.is_empty() {
        None
    } else {
        sqlx::query_scalar("SELECT slug FROM tenants WHERE id = $1")
            .bind(&user.tenant_id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten()
    };

    let enabled_modules = if user.tenant_id.is_empty() {
        Vec::new()
    } else {
        crate::routes::json_util::enabled_modules_for_tenant(&state.db, &user.tenant_id).await
    };

    let impersonation = match &impersonation {
        Some(check) => {
            Some(crate::routes::impersonation::me_details(&state, &user.tenant_id, check).await)
        }
        None => None,
    };

    Json(MeResponse {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        tenant_id: if user.tenant_id.is_empty() {
            None
        } else {
            Some(user.tenant_id)
        },
        tenant_slug,
        must_change_password: user.must_change_password,
        is_super_user: user.is_super_user,
        is_platform_admin: user.is_platform_admin,
        client_id: user.client_id,
        avatar_url,
        enabled_modules,
        impersonation,
    })
    .into_response()
}

#[derive(serde::Deserialize)]
pub struct SessionListQuery {
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

pub async fn list_sessions(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    axum::extract::Query(q): axum::extract::Query<SessionListQuery>,
) -> impl IntoResponse {
    let user = match require_user(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let limit = q.limit.unwrap_or(50).clamp(1, 200);
    let offset = q.offset.unwrap_or(0).max(0);
    let total: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::bigint FROM user_sessions WHERE user_id = $1 AND revoked_at IS NULL",
    )
    .bind(&user.id)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let rows: Vec<(
        String,
        Option<String>,
        Option<String>,
        Option<chrono::DateTime<chrono::Utc>>,
    )> = sqlx::query_as(
        r#"SELECT id, ip, user_agent, created_at
               FROM user_sessions
               WHERE user_id = $1 AND revoked_at IS NULL
               ORDER BY created_at DESC NULLS LAST
               LIMIT $2 OFFSET $3"#,
    )
    .bind(&user.id)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    let items: Vec<_> = rows
        .into_iter()
        .map(|(id, ip, ua, created)| {
            json!({
                "id": id,
                "ip": ip,
                "userAgent": ua,
                "createdAt": created,
            })
        })
        .collect();
    Json(json!({
        "items": items,
        "total": total,
        "limit": limit,
        "offset": offset,
        "hasMore": offset + (items.len() as i64) < total,
        "nextCursor": null
    }))
    .into_response()
}

pub async fn revoke_session(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> impl IntoResponse {
    let user = match require_user(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let jti: Option<String> = sqlx::query_scalar(
        "SELECT jti FROM user_sessions WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL",
    )
    .bind(&id)
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    let Some(jti) = jti else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail": "Session not found"})),
        )
            .into_response();
    };
    let _ =
        sqlx::query("UPDATE user_sessions SET revoked_at = NOW() WHERE id = $1 AND user_id = $2")
            .bind(&id)
            .bind(&user.id)
            .execute(&state.db)
            .await;
    let mut redis = state.redis.clone();
    let fail_closed = state.environment == "production";
    let _ = denylist_jti(&mut redis, &jti, 86_400, fail_closed).await;
    StatusCode::NO_CONTENT.into_response()
}

/// Any signed-in user (staff or portal). Delegates to the shared helper so token type, JTI
/// denylist and workspace checks are applied consistently (security finding H4).
async fn require_user(
    state: &AppState,
    headers: &HeaderMap,
    jar: &CookieJar,
) -> Result<UserRow, (StatusCode, Json<serde_json::Value>)> {
    crate::routes::staff::require_authenticated(state, headers, jar).await
}

pub async fn change_password(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<serde_json::Value>,
) -> impl IntoResponse {
    let user = match require_user(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if let Err(e) = crate::routes::impersonation::refuse_when_impersonating(&user) {
        return e.into_response();
    }
    if user.role != "client_portal" {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({"detail": "Not available for this account type"})),
        )
            .into_response();
    }
    let current = body
        .get("currentPassword")
        .or_else(|| body.get("current_password"))
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let new_pw = body
        .get("newPassword")
        .or_else(|| body.get("new_password"))
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if new_pw.len() < 8 {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "Password must be at least 8 characters"})),
        )
            .into_response();
    }
    let Some(ref hashed) = user.hashed_password else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "Account cannot change password"})),
        )
            .into_response();
    };
    if !verify_password(current, hashed) {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "Current password is incorrect"})),
        )
            .into_response();
    }
    let Ok(new_hash) = hash_password(new_pw) else {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": "Could not hash password"})),
        )
            .into_response();
    };
    let res = sqlx::query(
        r#"UPDATE users SET hashed_password = $1, must_change_password = false,
               password_changed_at = NOW() WHERE id = $2"#,
    )
    .bind(&new_hash)
    .bind(&user.id)
    .execute(&state.db)
    .await;
    if let Err(e) = res {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }
    Json(json!({
        "id": user.id,
        "email": user.email,
        "name": user.name,
        "role": user.role,
        "mustChangePassword": false,
        "clientId": user.client_id,
    }))
    .into_response()
}

#[utoipa::path(
    post,
    path = "/api/auth/logout",
    tag = "auth",
    responses((status = 200))
)]
pub async fn logout(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    if let Some(claims) = lcm_auth::extract_bearer(&headers)
        .and_then(|t| decode_token(&state.auth, &t).ok())
        .filter(|c| c.imp.is_some())
    {
        // The tab shares the super admin's cookies: end the impersonation, keep their session.
        return crate::routes::impersonation::end_by_claims(&state, &headers, &claims, "logout")
            .await;
    }
    let fail_closed = state.environment == "production";
    let mut redis = state.redis.clone();
    if let Some(token) = extract_access_token(&headers, &jar) {
        if let Ok(claims) = decode_token(&state.auth, &token) {
            let _ = denylist_jti(&mut redis, &claims.jti, ttl_until(claims.exp), fail_closed).await;
        }
    }
    if let Some(c) = jar.get(REFRESH_COOKIE) {
        if let Ok(claims) = decode_token(&state.auth, c.value()) {
            let _ = denylist_jti(&mut redis, &claims.jti, ttl_until(claims.exp), fail_closed).await;
        }
    }
    let mut response = (StatusCode::OK, Json(json!({"ok": true}))).into_response();
    for (k, v) in clear_auth_cookie_headers(&state.auth) {
        if let Ok(name) = axum::http::HeaderName::try_from(k) {
            if let Ok(val) = HeaderValue::from_str(&v) {
                response.headers_mut().append(name, val);
            }
        }
    }
    let _ = ACCESS_COOKIE;
    let _ = csrf_ok;
    response
}

/// Seconds until `exp` (unix seconds), floored at 60 so denylist keys always outlive clock skew.
fn ttl_until(exp: i64) -> u64 {
    let now = chrono::Utc::now().timestamp();
    (exp - now).max(60) as u64
}

fn unauthorized(detail: &str) -> axum::response::Response {
    (StatusCode::UNAUTHORIZED, Json(json!({ "detail": detail }))).into_response()
}

/// Exchange a refresh token for a new access token.
///
/// Hardened (security finding H4): the refresh JTI must not be denylisted, the user must still
/// exist, the new access token carries the user's `tenant_id`, and the refresh token is rotated —
/// the presented one is denylisted for its remaining lifetime so a stolen token cannot be replayed
/// after the legitimate client refreshes.
pub async fn refresh(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let raw = jar
        .get(REFRESH_COOKIE)
        .map(|c| c.value().to_string())
        .or_else(|| lcm_auth::extract_bearer(&headers));
    let Some(token) = raw else {
        return unauthorized("Missing refresh token");
    };
    let claims = match decode_token(&state.auth, &token) {
        Ok(c) if c.typ == "refresh" => c,
        _ => return unauthorized("Invalid refresh token"),
    };

    let fail_closed = state.environment == "production";
    let mut redis = state.redis.clone();
    match is_jti_denied(&mut redis, &claims.jti, fail_closed).await {
        Ok(true) => return unauthorized("Refresh token revoked"),
        Err(_) if fail_closed => {
            return (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(json!({"detail": "Auth dependency unavailable"})),
            )
                .into_response();
        }
        _ => {}
    }

    let tenant_id: Option<String> = match sqlx::query_scalar::<_, String>(
        "SELECT COALESCE(tenant_id, '') FROM users WHERE id = $1",
    )
    .bind(&claims.sub)
    .fetch_optional(&state.db)
    .await
    {
        Ok(Some(t)) => Some(t),
        Ok(None) => return unauthorized("User not found"),
        Err(e) => {
            tracing::error!(error = %e, "refresh user lookup failed");
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail": "Auth lookup failed"})),
            )
                .into_response();
        }
    };
    let tenant_claim = tenant_id.as_deref().filter(|t| !t.is_empty());

    let (Ok(access), Ok(new_refresh)) = (
        create_access_token(&state.auth, &claims.sub, tenant_claim),
        lcm_auth::create_refresh_token(&state.auth, &claims.sub),
    ) else {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": "Token issue failed"})),
        )
            .into_response();
    };

    // Rotate: revoke the presented refresh token before handing out the new one.
    if let Err(e) = denylist_jti(&mut redis, &claims.jti, ttl_until(claims.exp), fail_closed).await
    {
        tracing::error!(error = %e, "refresh rotation denylist write failed");
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({"detail": "Auth dependency unavailable"})),
        )
            .into_response();
    }

    let csrf = new_csrf_token();
    let mut response = (
        StatusCode::OK,
        // Mobile clients keep tokens in secure storage and read the rotated refresh token here.
        Json(json!({
            "access_token": access,
            "refresh_token": new_refresh,
            "token_type": "bearer"
        })),
    )
        .into_response();
    for (k, v) in set_auth_cookie_headers(&state.auth, &access, &csrf, Some(&new_refresh)) {
        if let Ok(name) = axum::http::HeaderName::try_from(k) {
            if let Ok(val) = HeaderValue::from_str(&v) {
                response.headers_mut().append(name, val);
            }
        }
    }
    response
}
