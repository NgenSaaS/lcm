//! TOTP MFA enroll / confirm / disable / status.

use crate::routes::staff::require_staff;
use crate::state::AppState;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use lcm_auth::{
    decrypt_secret, encrypt_secret, generate_totp_secret, totp_provisioning_uri, verify_totp,
};
use serde::Deserialize;
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/auth/mfa/enroll", post(enroll))
        .route("/api/auth/mfa/confirm", post(confirm))
        .route("/api/auth/mfa/disable", post(disable))
        .route("/api/auth/mfa/status", get(status))
}

#[derive(Deserialize)]
pub struct CodeBody {
    #[serde(alias = "mfaCode")]
    pub code: Option<String>,
}

async fn enroll(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if let Err(e) = crate::routes::impersonation::refuse_when_impersonating(&user) {
        return e.into_response();
    }
    let secret = generate_totp_secret();
    let enc = encrypt_secret(&secret);
    let _ = sqlx::query(
        r#"INSERT INTO user_mfa_secrets (user_id, tenant_id, secret_encrypted, enabled)
           VALUES ($1, $2, $3, false)
           ON CONFLICT (user_id) DO UPDATE SET
             secret_encrypted = EXCLUDED.secret_encrypted,
             enabled = false,
             enabled_at = NULL,
             tenant_id = EXCLUDED.tenant_id"#,
    )
    .bind(&user.id)
    .bind(&user.tenant_id)
    .bind(&enc)
    .execute(&state.db)
    .await;
    let uri = totp_provisioning_uri(&user.email, &secret, "Logistics CRM").unwrap_or_default();
    Json(json!({"secret": secret, "otpauthUri": uri})).into_response()
}

async fn confirm(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<CodeBody>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if let Err(e) = crate::routes::impersonation::refuse_when_impersonating(&user) {
        return e.into_response();
    }
    let code = body.code.unwrap_or_default();
    let stored: Option<(String,)> =
        sqlx::query_as("SELECT secret_encrypted FROM user_mfa_secrets WHERE user_id = $1")
            .bind(&user.id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
    let Some((enc,)) = stored else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "Enroll MFA first"})),
        )
            .into_response();
    };
    let secret = match decrypt_secret(&enc) {
        Ok(s) => s,
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail": e.to_string()})),
            )
                .into_response();
        }
    };
    if !verify_totp(&secret, &code) {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "Invalid MFA code"})),
        )
            .into_response();
    }
    let _ = sqlx::query(
        "UPDATE user_mfa_secrets SET enabled = true, enabled_at = NOW() WHERE user_id = $1",
    )
    .bind(&user.id)
    .execute(&state.db)
    .await;
    Json(json!({"ok": true, "enabled": true})).into_response()
}

async fn disable(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<CodeBody>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if let Err(e) = crate::routes::impersonation::refuse_when_impersonating(&user) {
        return e.into_response();
    }
    let code = body.code.unwrap_or_default();
    let stored: Option<(String, bool)> = sqlx::query_as(
        "SELECT secret_encrypted, COALESCE(enabled,false) FROM user_mfa_secrets WHERE user_id = $1",
    )
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    if let Some((enc, enabled)) = stored {
        if enabled {
            let secret = decrypt_secret(&enc).unwrap_or_default();
            if !verify_totp(&secret, &code) {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({"detail": "Invalid MFA code"})),
                )
                    .into_response();
            }
        }
    }
    let _ = sqlx::query("DELETE FROM user_mfa_secrets WHERE user_id = $1")
        .bind(&user.id)
        .execute(&state.db)
        .await;
    Json(json!({"ok": true, "enabled": false})).into_response()
}

async fn status(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let enabled: bool = sqlx::query_scalar(
        "SELECT COALESCE(enabled,false) FROM user_mfa_secrets WHERE user_id = $1",
    )
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten()
    .unwrap_or(false);
    Json(json!({"enabled": enabled})).into_response()
}

pub async fn user_mfa_enabled(db: &sqlx::PgPool, user_id: &str) -> bool {
    sqlx::query_scalar("SELECT COALESCE(enabled,false) FROM user_mfa_secrets WHERE user_id = $1")
        .bind(user_id)
        .fetch_optional(db)
        .await
        .ok()
        .flatten()
        .unwrap_or(false)
}

pub async fn verify_user_mfa(db: &sqlx::PgPool, user_id: &str, code: &str) -> bool {
    let stored: Option<(String, bool)> = sqlx::query_as(
        "SELECT secret_encrypted, COALESCE(enabled,false) FROM user_mfa_secrets WHERE user_id = $1",
    )
    .bind(user_id)
    .fetch_optional(db)
    .await
    .ok()
    .flatten();
    let Some((enc, enabled)) = stored else {
        return false;
    };
    if !enabled {
        return false;
    }
    let Ok(secret) = decrypt_secret(&enc) else {
        return false;
    };
    verify_totp(&secret, code)
}
