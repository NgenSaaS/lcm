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
    let impersonation = crate::routes::impersonation::check_token(state, &claims).await?;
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
    let mut user: UserRow = match user_result {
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
    if let Some(imp) = impersonation {
        user.impersonated_by = Some(imp.actor_id);
        user.impersonation_id = Some(imp.imp_id);
    }
    ensure_workspace_matches(state, headers, &user).await?;
    Ok(user)
}

/// Reject requests whose Host subdomain / `X-Tenant-Slug` names a different workspace than the
/// authenticated user's tenant. Handlers always scope data by `user.tenant_id`; this check makes a
/// mismatch an explicit 403 instead of a silent cross-workspace request (security finding C2).
/// Platform admins are exempt because they operate across tenants from the control plane.
pub async fn ensure_workspace_matches(
    state: &AppState,
    headers: &HeaderMap,
    user: &UserRow,
) -> Result<(), (StatusCode, Json<serde_json::Value>)> {
    if user.is_platform_admin {
        return Ok(());
    }
    ensure_workspace_is(state, headers, &user.tenant_id).await
}

/// 403 when the request names a workspace (Host subdomain / `X-Tenant-Slug`) other than
/// `tenant_id`. Requests that name no workspace pass.
pub async fn ensure_workspace_is(
    state: &AppState,
    headers: &HeaderMap,
    tenant_id: &str,
) -> Result<(), (StatusCode, Json<serde_json::Value>)> {
    let root = std::env::var("ROOT_DOMAIN").unwrap_or_default();
    let Some(slug) = lcm_tenant::resolve_slug_from_headers(headers, &root) else {
        return Ok(());
    };
    let requested: Option<String> =
        sqlx::query_scalar("SELECT id FROM tenants WHERE lower(slug) = lower($1) LIMIT 1")
            .bind(&slug)
            .fetch_optional(&state.db)
            .await
            .map_err(|e| {
                tracing::error!(error = %e, "workspace lookup failed");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(json!({"detail": "Auth lookup failed"})),
                )
            })?;
    match requested {
        Some(tid) if tid != tenant_id => Err((
            StatusCode::FORBIDDEN,
            Json(json!({"detail": "This account does not belong to the requested workspace"})),
        )),
        _ => Ok(()),
    }
}

/// Begin a tenant transaction with Postgres RLS enforced (ADR-0002): `SET LOCAL ROLE lcm_app` +
/// `app.tenant_id`. Every statement run on it is filtered by the database even if its SQL omits a
/// tenant predicate. Reads may simply drop the transaction; writes must `commit()`.
pub async fn tenant_tx<'a>(
    state: &'a AppState,
    tenant_id: &str,
) -> Result<sqlx::Transaction<'a, sqlx::Postgres>, (StatusCode, Json<serde_json::Value>)> {
    if tenant_id.is_empty() && is_production() {
        return Err(no_workspace_error());
    }
    lcm_db::begin_tenant_tx(&state.db, tenant_id)
        .await
        .map_err(|e| rls_error(&e))
}

fn is_production() -> bool {
    std::env::var("ENVIRONMENT").unwrap_or_default() == "production"
}

/// A signed-in account with no workspace (e.g. a platform admin on the apex domain) asked for
/// tenant data. Production refuses an empty tenant for RLS; say so with a 403 instead of a
/// misleading 500 "Database unavailable".
pub fn no_workspace_error() -> (StatusCode, Json<serde_json::Value>) {
    (
        StatusCode::FORBIDDEN,
        Json(json!({
            "detail": "This account is not linked to a workspace. Open your workspace address to use the CRM.",
            "code": "no_workspace",
        })),
    )
}

/// Map a tenant-transaction setup/commit failure to a generic 500 (details only in logs).
pub fn rls_error(e: &dyn std::fmt::Display) -> (StatusCode, Json<serde_json::Value>) {
    tracing::error!(error = %e, "tenant transaction failed");
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        Json(json!({"detail": "Database unavailable"})),
    )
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
        "isPrimaryPlatformAdmin": u.is_platform_admin
            && u.id == crate::routes::platform_admin::primary_admin_id(),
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

#[cfg(test)]
mod no_workspace_tests {
    use super::*;

    #[test]
    fn tenantless_account_gets_403_not_500() {
        let (status, Json(body)) = no_workspace_error();
        assert_eq!(status, StatusCode::FORBIDDEN);
        assert_eq!(body["code"], "no_workspace");
    }
}
