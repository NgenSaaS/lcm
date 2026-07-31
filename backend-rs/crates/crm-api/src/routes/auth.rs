use crate::state::AppState;
use axum::extract::State;
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use lcm_auth::{
    clear_auth_cookie_headers, create_access_token, create_refresh_token, csrf_ok,
    decode_token, denylist_jti, extract_access_token, hash_password, is_jti_denied, new_csrf_token,
    set_auth_cookie_headers, verify_password, UserRow, ACCESS_COOKIE, REFRESH_COOKIE,
};
use lcm_domain::{ErrorBody, LoginRequest, MeResponse, TokenResponse};
use lcm_tenant::RequestTenant;
use serde_json::json;
use validator::Validate;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/auth/login", post(login))
        .route("/api/auth/me", get(me))
        .route("/api/auth/logout", post(logout))
        .route("/api/auth/refresh", post(refresh))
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
    if let Err(e) = body.validate() {
        return (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }

    let tenant_id: Option<(String,)> = sqlx::query_as(
        "SELECT id FROM tenants WHERE lower(slug) = lower($1) LIMIT 1",
    )
    .bind(&tenant.slug)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    let Some((tid,)) = tenant_id else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail": "Invalid credentials"})),
        )
            .into_response();
    };

    let user: Option<UserRow> = sqlx::query_as(
        r#"
        SELECT id, tenant_id, email, name, role, hashed_password,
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
    .flatten();

    let Some(user) = user else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail": "Invalid credentials"})),
        )
            .into_response();
    };

    let hash = user.hashed_password.as_deref().unwrap_or("");
    if !verify_password(&body.password, hash) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail": "Invalid credentials"})),
        )
            .into_response();
    }

    let access = match create_access_token(&state.auth, &user.id, Some(&user.tenant_id)) {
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
    };

    let mut response = (StatusCode::OK, Json(payload)).into_response();
    if state.auth.auth_cookie_enabled {
        for (k, v) in set_auth_cookie_headers(
            &state.auth,
            &access,
            &csrf,
            refresh.as_deref(),
        ) {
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
    if let Some(mut redis) = state.redis.clone() {
        if is_jti_denied(&mut redis, &claims.jti).await.unwrap_or(false) {
            return (
                StatusCode::UNAUTHORIZED,
                Json(json!({"detail": "Token revoked"})),
            )
                .into_response();
        }
    }

    let user: Option<UserRow> = sqlx::query_as(
        r#"
        SELECT id, tenant_id, email, name, role, hashed_password,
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

    Json(MeResponse {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        tenant_id: user.tenant_id,
        must_change_password: user.must_change_password,
        is_platform_admin: user.is_platform_admin,
        client_id: user.client_id,
    })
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
    if let Some(token) = extract_access_token(&headers, &jar) {
        if let Ok(claims) = decode_token(&state.auth, &token) {
            if let Some(mut redis) = state.redis.clone() {
                let _ = denylist_jti(&mut redis, &claims.jti, 86400).await;
            }
        }
    }
    if let Some(c) = jar.get(REFRESH_COOKIE) {
        if let Ok(claims) = decode_token(&state.auth, c.value()) {
            if let Some(mut redis) = state.redis.clone() {
                let _ = denylist_jti(&mut redis, &claims.jti, 86400 * 14).await;
            }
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
    let _ = hash_password;
    response
}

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
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail": "Missing refresh token"})),
        )
            .into_response();
    };
    let claims = match decode_token(&state.auth, &token) {
        Ok(c) if c.typ == "refresh" => c,
        _ => {
            return (
                StatusCode::UNAUTHORIZED,
                Json(json!({"detail": "Invalid refresh token"})),
            )
                .into_response();
        }
    };
    let access = create_access_token(&state.auth, &claims.sub, None).unwrap_or_default();
    let csrf = new_csrf_token();
    let mut response = (
        StatusCode::OK,
        Json(json!({"access_token": access, "token_type": "bearer"})),
    )
        .into_response();
    for (k, v) in set_auth_cookie_headers(&state.auth, &access, &csrf, None) {
        if let Ok(name) = axum::http::HeaderName::try_from(k) {
            if let Ok(val) = HeaderValue::from_str(&v) {
                response.headers_mut().append(name, val);
            }
        }
    }
    response
}
