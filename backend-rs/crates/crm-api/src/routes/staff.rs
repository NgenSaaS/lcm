//! Shared staff auth helper for route modules.

use crate::state::AppState;
use axum::http::{HeaderMap, StatusCode};
use axum::Json;
use axum_extra::extract::CookieJar;
use lcm_auth::{decode_token, extract_access_token, UserRow};
use serde_json::json;

pub async fn require_staff(
    state: &AppState,
    headers: &HeaderMap,
    jar: &CookieJar,
) -> Result<UserRow, (StatusCode, Json<serde_json::Value>)> {
    let user = require_authenticated(state, headers, jar).await?;
    if user.role == "client_portal" {
        return Err((StatusCode::FORBIDDEN, Json(json!({"detail": "Staff only"}))));
    }
    // SaaS paywall (skip for platform admins managing the fleet)
    if !user.is_platform_admin {
        crate::routes::billing::assert_subscription_active(state, &user.tenant_id).await?;
    }
    Ok(user)
}

/// Any signed-in user, including client portal accounts (read-only shared endpoints).
pub async fn require_authenticated(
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
    let fail_closed = state.environment == "production";
    let mut redis = state.redis.clone();
    match lcm_auth::is_jti_denied(&mut redis, &claims.jti, fail_closed).await {
        Ok(true) => {
            return Err((
                StatusCode::UNAUTHORIZED,
                Json(json!({"detail": "Token revoked"})),
            ));
        }
        Err(_) if fail_closed => {
            return Err((
                StatusCode::SERVICE_UNAVAILABLE,
                Json(json!({"detail": "Auth dependency unavailable"})),
            ));
        }
        _ => {}
    }
    let tid_claim = claims.tenant_id.clone();
    let user_result = if let Some(ref tid) = tid_claim {
        sqlx::query_as::<_, UserRow>(
            r#"
            SELECT id, COALESCE(tenant_id, '') AS tenant_id, email, name, role, hashed_password,
                   COALESCE(is_super_user, false) AS is_super_user,
                   COALESCE(is_platform_admin, false) AS is_platform_admin,
                   client_id, COALESCE(must_change_password, false) AS must_change_password
            FROM users WHERE id = $1 AND tenant_id = $2
            "#,
        )
        .bind(&claims.sub)
        .bind(tid)
        .fetch_optional(&state.db)
        .await
    } else {
        sqlx::query_as::<_, UserRow>(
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
    };
    let user: UserRow = match user_result {
        Ok(Some(u)) => u,
        Ok(None) => {
            return Err((
                StatusCode::UNAUTHORIZED,
                Json(json!({"detail": "User not found"})),
            ));
        }
        Err(e) => {
            tracing::error!(error = %e, user_id = %claims.sub, "require_staff user lookup failed");
            return Err((
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail": "Auth lookup failed"})),
            ));
        }
    };
    Ok(user)
}

pub fn user_out(u: &UserRow) -> serde_json::Value {
    json!({
        "id": u.id,
        "email": u.email,
        "name": u.name,
        "role": u.role,
        "tenantId": u.tenant_id,
        "isSuperUser": u.is_super_user,
        "isPlatformAdmin": u.is_platform_admin,
        "clientId": u.client_id,
        "mustChangePassword": u.must_change_password,
    })
}

pub async fn count_table(db: &sqlx::PgPool, table: &str, tenant_id: &str) -> i64 {
    // table names are internal constants only
    let sql = format!("SELECT COUNT(*)::bigint FROM {table} WHERE tenant_id = $1");
    sqlx::query_scalar::<_, i64>(&sql)
        .bind(tenant_id)
        .fetch_one(db)
        .await
        .unwrap_or(0)
}
