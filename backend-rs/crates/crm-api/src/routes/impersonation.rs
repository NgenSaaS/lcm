//! Super-admin impersonation (support and debugging).
//!
//! Rules:
//! - only a super admin of a workspace may impersonate, and only staff of that same workspace
//!   (never themselves, client-portal accounts or platform admins);
//! - one impersonation at a time per super admin: starting another ends the previous one;
//! - the browser gets a one-time hand-off code (60 s), which the new tab exchanges — with the
//!   super admin's own session present — for a short-lived access token bound to the
//!   `user_impersonations` row. No refresh token exists for it;
//! - every request with that token re-checks the row (open, unexpired) and that the actor is
//!   still a super admin, so ending it cuts the tab off at once;
//! - an impersonated session cannot change the password or MFA, or impersonate further;
//! - start, hand-off and end are written to `audit_events` with both user ids.

use crate::middleware_layer::client_ip;
use crate::routes::staff::{ensure_workspace_is, require_staff};
use crate::state::AppState;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use chrono::{DateTime, Duration, Utc};
use lcm_auth::{decode_token, extract_access_token, TokenClaims, UserRow};
use rand::Rng;
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

const HANDOFF_SECONDS: i64 = 60;
const CODE_PREFIX: &str = "imp1";

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/users/{id}/impersonate", post(start))
        .route("/api/users/impersonation", get(active).delete(end_own))
        .route("/api/auth/impersonation/exchange", post(exchange))
        .route("/api/auth/impersonation/end", post(end_current))
}

fn session_minutes() -> i64 {
    std::env::var("IMPERSONATION_MINUTES")
        .ok()
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(30)
        .clamp(5, 120)
}

fn err(status: StatusCode, detail: &str) -> Response {
    (status, Json(json!({ "detail": detail }))).into_response()
}

fn internal(context: &str, e: &dyn std::fmt::Display) -> Response {
    tracing::error!(error = %e, context, "impersonation request failed");
    err(StatusCode::INTERNAL_SERVER_ERROR, "Something went wrong")
}

fn sha256_hex(s: &str) -> String {
    hex::encode(Sha256::digest(s.as_bytes()))
}

fn random_hex(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    rand::thread_rng().fill(&mut buf[..]);
    hex::encode(buf)
}

fn user_agent(headers: &HeaderMap) -> String {
    headers
        .get(axum::http::header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .chars()
        .take(400)
        .collect()
}

fn trust_xff() -> bool {
    std::env::var("TRUST_FORWARDED_FOR")
        .map(|v| v == "true" || v == "1")
        .unwrap_or_else(|_| std::env::var("ENVIRONMENT").unwrap_or_default() == "production")
}

async fn audit(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: &str,
    actor: &str,
    action: &str,
    imp_id: &str,
    meta: Value,
    ip: &str,
) {
    let _ = sqlx::query(
        r#"INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, ip, metadata, created_at)
           VALUES ($1, $2, $3, $4, 'user_impersonation', $5, $6, $7, NOW())"#,
    )
    .bind(format!("aud_{}", random_hex(8)))
    .bind(tenant_id)
    .bind(actor)
    .bind(action)
    .bind(imp_id)
    .bind(ip)
    .bind(meta)
    .execute(&mut **tx)
    .await;
}

/// A super admin acting as themselves (not through an impersonated session); `Some` = refusal.
fn refuse_unless_super_admin(user: &UserRow) -> Option<Response> {
    if user.impersonated_by.is_some() {
        return Some(err(
            StatusCode::FORBIDDEN,
            "Not available while impersonating a user",
        ));
    }
    if !(user.role == "admin" && user.is_super_user) || user.tenant_id.is_empty() {
        return Some(err(
            StatusCode::FORBIDDEN,
            "Only a super admin can impersonate users",
        ));
    }
    None
}

/// Refuse an action that must not happen inside an impersonated session.
pub fn refuse_when_impersonating(
    user: &UserRow,
) -> Result<(), (StatusCode, Json<serde_json::Value>)> {
    if user.impersonated_by.is_some() {
        return Err((
            StatusCode::FORBIDDEN,
            Json(json!({"detail": "Not available while impersonating a user"})),
        ));
    }
    Ok(())
}

pub struct ImpersonationCheck {
    pub actor_id: String,
    pub imp_id: String,
    pub expires_at: DateTime<Utc>,
}

/// Validate the impersonation an access token is bound to. `Ok(None)` for normal tokens.
pub async fn check_token(
    state: &AppState,
    claims: &TokenClaims,
) -> Result<Option<ImpersonationCheck>, (StatusCode, Json<serde_json::Value>)> {
    let (Some(imp_id), Some(actor)) = (claims.imp.as_deref(), claims.act.as_deref()) else {
        if claims.imp.is_some() || claims.act.is_some() {
            return Err(ended());
        }
        return Ok(None);
    };
    let Some(tenant) = claims.tenant_id.as_deref().filter(|t| !t.is_empty()) else {
        return Err(ended());
    };
    let mut tx = lcm_db::begin_tenant_tx(&state.db, tenant)
        .await
        .map_err(|e| crate::routes::staff::rls_error(&e))?;
    let row: Option<(String, String, DateTime<Utc>, bool)> = sqlx::query_as(
        r#"SELECT i.actor_user_id, i.target_user_id, i.expires_at,
                  EXISTS (SELECT 1 FROM users a WHERE a.id = i.actor_user_id AND a.tenant_id = i.tenant_id
                          AND a.role = 'admin' AND COALESCE(a.is_super_user, false))
           FROM user_impersonations i
           WHERE i.id = $1 AND i.ended_at IS NULL AND i.handoff_used_at IS NOT NULL
             AND i.expires_at > NOW()"#,
    )
    .bind(imp_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| crate::routes::staff::rls_error(&e))?;
    drop(tx);
    match row {
        Some((a, t, exp, actor_ok)) if a == actor && t == claims.sub && actor_ok => {
            Ok(Some(ImpersonationCheck {
                actor_id: a,
                imp_id: imp_id.to_string(),
                expires_at: exp,
            }))
        }
        _ => Err(ended()),
    }
}

fn ended() -> (StatusCode, Json<serde_json::Value>) {
    (
        StatusCode::UNAUTHORIZED,
        Json(json!({"detail": "This impersonation has ended", "code": "impersonation_ended"})),
    )
}

/// `/me` details for the banner in an impersonated tab.
pub async fn me_details(state: &AppState, tenant_id: &str, check: &ImpersonationCheck) -> Value {
    let actor: Option<(String, Option<String>)> =
        match lcm_db::begin_tenant_tx(&state.db, tenant_id).await {
            Ok(mut tx) => sqlx::query_as("SELECT email, name FROM users WHERE id = $1")
                .bind(&check.actor_id)
                .fetch_optional(&mut *tx)
                .await
                .ok()
                .flatten(),
            Err(_) => None,
        };
    let (email, name) = actor.unwrap_or_default();
    json!({
        "id": check.imp_id,
        "actorId": check.actor_id,
        "actorEmail": email,
        "actorName": name,
        "expiresAt": check.expires_at,
    })
}

/// End every open impersonation of `actor` (within the open transaction's workspace).
async fn end_open(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    actor: &str,
    reason: &str,
) -> Result<Vec<(String, String)>, sqlx::Error> {
    sqlx::query_as(
        r#"UPDATE user_impersonations SET ended_at = NOW(), ended_reason = $2
           WHERE actor_user_id = $1 AND ended_at IS NULL
           RETURNING id, target_user_id"#,
    )
    .bind(actor)
    .bind(reason)
    .fetch_all(&mut **tx)
    .await
}

// ── POST /api/users/{id}/impersonate ─────────────────────────────────────────────────────────

async fn start(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(target_id): Path<String>,
) -> Response {
    let actor = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if let Some(r) = refuse_unless_super_admin(&actor) {
        return r;
    }
    if target_id == actor.id {
        return err(StatusCode::BAD_REQUEST, "You cannot impersonate yourself");
    }
    let mut tx = match lcm_db::begin_tenant_tx(&state.db, &actor.tenant_id).await {
        Ok(t) => t,
        Err(e) => return internal("begin", &e),
    };
    // Same workspace only: the lookup is scoped to the actor's tenant (and RLS).
    let target: Option<(String, Option<String>, String, bool)> = match sqlx::query_as(
        r#"SELECT email, name, role, COALESCE(is_platform_admin, false)
           FROM users WHERE id = $1 AND tenant_id = $2"#,
    )
    .bind(&target_id)
    .bind(&actor.tenant_id)
    .fetch_optional(&mut *tx)
    .await
    {
        Ok(t) => t,
        Err(e) => return internal("target", &e),
    };
    let Some((email, name, role, platform)) = target else {
        return err(StatusCode::NOT_FOUND, "User not found in this workspace");
    };
    if role == "client_portal" {
        return err(
            StatusCode::BAD_REQUEST,
            "Client portal accounts cannot be impersonated",
        );
    }
    if platform {
        return err(
            StatusCode::BAD_REQUEST,
            "Platform admins cannot be impersonated",
        );
    }

    let ip = client_ip(&headers, trust_xff());
    // One at a time: starting a new impersonation ends the previous one.
    let replaced = match end_open(&mut tx, &actor.id, "replaced").await {
        Ok(r) => r,
        Err(e) => return internal("end previous", &e),
    };
    for (old_id, old_target) in &replaced {
        audit(
            &mut tx,
            &actor.tenant_id,
            &actor.id,
            "impersonation.ended",
            old_id,
            json!({"targetUserId": old_target, "reason": "replaced"}),
            &ip,
        )
        .await;
    }

    let imp_id = format!("imp_{}", random_hex(10));
    let secret = random_hex(24);
    let code = format!("{CODE_PREFIX}.{}.{imp_id}.{secret}", actor.tenant_id);
    let now = Utc::now();
    let expires_at = now + Duration::minutes(session_minutes());
    if let Err(e) = sqlx::query(
        r#"INSERT INTO user_impersonations
             (id, tenant_id, actor_user_id, target_user_id, handoff_sha256, handoff_expires_at,
              started_at, expires_at, ip, user_agent)
           VALUES ($1,$2,$3,$4,$5,$6,NOW(),$7,$8,$9)"#,
    )
    .bind(&imp_id)
    .bind(&actor.tenant_id)
    .bind(&actor.id)
    .bind(&target_id)
    .bind(sha256_hex(&code))
    .bind(now + Duration::seconds(HANDOFF_SECONDS))
    .bind(expires_at)
    .bind(&ip)
    .bind(user_agent(&headers))
    .execute(&mut *tx)
    .await
    {
        return internal("insert", &e);
    }
    audit(
        &mut tx,
        &actor.tenant_id,
        &actor.id,
        "impersonation.started",
        &imp_id,
        json!({"targetUserId": target_id, "targetEmail": email, "targetRole": role, "expiresAt": expires_at}),
        &ip,
    )
    .await;
    if let Err(e) = tx.commit().await {
        return internal("commit", &e);
    }
    tracing::warn!(tenant_id = %actor.tenant_id, actor = %actor.id, target = %target_id, imp = %imp_id, "impersonation started");
    Json(json!({
        "id": imp_id,
        "handoffCode": code,
        "handoffExpiresInSeconds": HANDOFF_SECONDS,
        "expiresAt": expires_at,
        "target": {"id": target_id, "email": email, "name": name, "role": role},
        "replaced": replaced.len(),
    }))
    .into_response()
}

// ── POST /api/auth/impersonation/exchange ────────────────────────────────────────────────────

#[derive(Deserialize)]
struct ExchangeBody {
    code: String,
}

/// Swap the one-time hand-off code for the impersonation access token. The request must also
/// carry the super admin's own session (the new tab shares the browser's cookies), so a leaked
/// code is useless anywhere else.
async fn exchange(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<ExchangeBody>,
) -> Response {
    let code = body.code.trim().to_string();
    let parts: Vec<&str> = code.split('.').collect();
    let [prefix, tenant_id, imp_id, secret] = parts.as_slice() else {
        return err(StatusCode::UNAUTHORIZED, "Invalid or expired link");
    };
    if *prefix != CODE_PREFIX || tenant_id.is_empty() || imp_id.is_empty() || secret.len() != 48 {
        return err(StatusCode::UNAUTHORIZED, "Invalid or expired link");
    }
    if let Err(e) = ensure_workspace_is(&state, &headers, tenant_id).await {
        return e.into_response();
    }
    // The super admin's own session.
    let Some(own) = extract_access_token(&headers, &jar)
        .and_then(|t| decode_token(&state.auth, &t).ok())
        .filter(|c| c.typ == "access" && c.imp.is_none())
    else {
        return err(
            StatusCode::UNAUTHORIZED,
            "Open this link in the browser where you are signed in as super admin",
        );
    };

    let mut tx = match lcm_db::begin_tenant_tx(&state.db, tenant_id).await {
        Ok(t) => t,
        Err(e) => return internal("begin", &e),
    };
    let row: Option<(String, String, String, DateTime<Utc>)> = match sqlx::query_as(
        r#"UPDATE user_impersonations SET handoff_used_at = NOW()
           WHERE id = $1 AND handoff_sha256 = $2 AND handoff_used_at IS NULL
             AND handoff_expires_at > NOW() AND ended_at IS NULL AND expires_at > NOW()
           RETURNING actor_user_id, target_user_id, tenant_id, expires_at"#,
    )
    .bind(imp_id)
    .bind(sha256_hex(&code))
    .fetch_optional(&mut *tx)
    .await
    {
        Ok(r) => r,
        Err(e) => return internal("exchange", &e),
    };
    let Some((actor_id, target_id, tid, expires_at)) = row else {
        return err(StatusCode::UNAUTHORIZED, "Invalid or expired link");
    };
    if own.sub != actor_id {
        // Do not burn the code for someone else's browser.
        let _ = tx.rollback().await;
        return err(
            StatusCode::UNAUTHORIZED,
            "Open this link in the browser where you are signed in as super admin",
        );
    }
    let target: Option<(String, Option<String>, String)> =
        sqlx::query_as("SELECT email, name, role FROM users WHERE id = $1")
            .bind(&target_id)
            .fetch_optional(&mut *tx)
            .await
            .ok()
            .flatten();
    let Some((email, name, role)) = target else {
        return err(StatusCode::UNAUTHORIZED, "Invalid or expired link");
    };
    let token = match lcm_auth::create_impersonation_token(
        &state.auth,
        &target_id,
        &tid,
        &actor_id,
        imp_id,
        expires_at,
    ) {
        Ok(t) => t,
        Err(e) => return internal("token", &e),
    };
    let ip = client_ip(&headers, trust_xff());
    audit(
        &mut tx,
        &tid,
        &actor_id,
        "impersonation.opened",
        imp_id,
        json!({"targetUserId": target_id}),
        &ip,
    )
    .await;
    if let Err(e) = tx.commit().await {
        return internal("commit", &e);
    }
    Json(json!({
        "accessToken": token,
        "tokenType": "bearer",
        "expiresAt": expires_at,
        "impersonationId": imp_id,
        "user": {"id": target_id, "email": email, "name": name, "role": role},
    }))
    .into_response()
}

// ── ending ───────────────────────────────────────────────────────────────────────────────────

/// End the impersonation behind the current (impersonated) token.
async fn end_current(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> Response {
    let Some(claims) = extract_access_token(&headers, &jar)
        .and_then(|t| decode_token(&state.auth, &t).ok())
        .filter(|c| c.typ == "access")
    else {
        return err(StatusCode::UNAUTHORIZED, "Not authenticated");
    };
    end_by_claims(&state, &headers, &claims, "ended").await
}

/// Called by logout with an impersonation token: end it instead of signing the browser out.
pub async fn end_by_claims(
    state: &AppState,
    headers: &HeaderMap,
    claims: &TokenClaims,
    reason: &str,
) -> Response {
    let (Some(imp_id), Some(actor), Some(tenant)) = (
        claims.imp.as_deref(),
        claims.act.as_deref(),
        claims.tenant_id.as_deref(),
    ) else {
        return err(StatusCode::BAD_REQUEST, "Not an impersonated session");
    };
    let mut tx = match lcm_db::begin_tenant_tx(&state.db, tenant).await {
        Ok(t) => t,
        Err(e) => return internal("begin", &e),
    };
    let n = sqlx::query(
        r#"UPDATE user_impersonations SET ended_at = NOW(), ended_reason = $3
           WHERE id = $1 AND actor_user_id = $2 AND ended_at IS NULL"#,
    )
    .bind(imp_id)
    .bind(actor)
    .bind(reason)
    .execute(&mut *tx)
    .await
    .map(|r| r.rows_affected())
    .unwrap_or(0);
    if n > 0 {
        let ip = client_ip(headers, trust_xff());
        audit(
            &mut tx,
            tenant,
            actor,
            "impersonation.ended",
            imp_id,
            json!({"targetUserId": claims.sub, "reason": reason}),
            &ip,
        )
        .await;
    }
    if let Err(e) = tx.commit().await {
        return internal("commit", &e);
    }
    Json(json!({"ok": true, "ended": n > 0})).into_response()
}

/// The super admin's open impersonation, if any (for the Users page).
async fn active(State(state): State<AppState>, jar: CookieJar, headers: HeaderMap) -> Response {
    let actor = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if actor.impersonated_by.is_some() || !(actor.role == "admin" && actor.is_super_user) {
        return Json(json!({"active": null})).into_response();
    }
    let mut tx = match lcm_db::begin_tenant_tx(&state.db, &actor.tenant_id).await {
        Ok(t) => t,
        Err(e) => return internal("begin", &e),
    };
    let row: Option<(String, String, Option<String>, String, DateTime<Utc>)> = sqlx::query_as(
        r#"SELECT i.id, i.target_user_id, u.name, u.email, i.expires_at
           FROM user_impersonations i JOIN users u ON u.id = i.target_user_id
           WHERE i.actor_user_id = $1 AND i.ended_at IS NULL AND i.expires_at > NOW()
           ORDER BY i.started_at DESC LIMIT 1"#,
    )
    .bind(&actor.id)
    .fetch_optional(&mut *tx)
    .await
    .ok()
    .flatten();
    Json(json!({
        "active": row.map(|(id, uid, name, email, exp)| json!({
            "id": id, "expiresAt": exp,
            "target": {"id": uid, "name": name, "email": email},
        }))
    }))
    .into_response()
}

/// The super admin ends their open impersonation from their own tab.
async fn end_own(State(state): State<AppState>, jar: CookieJar, headers: HeaderMap) -> Response {
    let actor = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if let Some(r) = refuse_unless_super_admin(&actor) {
        return r;
    }
    let mut tx = match lcm_db::begin_tenant_tx(&state.db, &actor.tenant_id).await {
        Ok(t) => t,
        Err(e) => return internal("begin", &e),
    };
    let ended = match end_open(&mut tx, &actor.id, "ended").await {
        Ok(r) => r,
        Err(e) => return internal("end", &e),
    };
    let ip = client_ip(&headers, trust_xff());
    for (id, target) in &ended {
        audit(
            &mut tx,
            &actor.tenant_id,
            &actor.id,
            "impersonation.ended",
            id,
            json!({"targetUserId": target, "reason": "ended"}),
            &ip,
        )
        .await;
    }
    if let Err(e) = tx.commit().await {
        return internal("commit", &e);
    }
    Json(json!({"ok": true, "ended": ended.len()})).into_response()
}
