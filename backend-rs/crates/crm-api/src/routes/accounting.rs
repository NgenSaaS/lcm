//! Accounting settings + Xero OAuth start/callback (token store) + outbox list.

use crate::routes::staff::require_staff;
use crate::state::AppState;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Redirect};
use axum::routing::{get, post};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use lcm_auth::{decrypt_secret, encrypt_secret};
use serde::Deserialize;
use serde_json::json;
use sha2::Sha256;
use uuid::Uuid;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/api/integrations/accounting/settings",
            get(get_settings).put(put_settings),
        )
        .route("/api/integrations/accounting/health", get(health))
        .route("/api/integrations/accounting/outbox", get(list_outbox))
        .route(
            "/api/integrations/accounting/oauth/xero/start",
            get(xero_start),
        )
        .route(
            "/api/integrations/accounting/oauth/xero/callback",
            get(xero_callback),
        )
        .route(
            "/api/integrations/accounting/oauth/xero/disconnect",
            post(xero_disconnect),
        )
        .route("/api/webhooks/xero", post(xero_webhook))
}

async fn get_settings(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let row: Option<(Option<String>, bool, Option<String>, Option<String>, Option<serde_json::Value>)> =
        sqlx::query_as(
            r#"SELECT provider, COALESCE(enabled,false), org_id, sync_mode, account_mappings
               FROM accounting_sync_settings WHERE tenant_id = $1"#,
        )
        .bind(&user.tenant_id)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten();
    match row {
        Some((provider, enabled, org_id, sync_mode, mappings)) => Json(json!({
            "provider": provider,
            "enabled": enabled,
            "orgId": org_id,
            "syncMode": sync_mode.unwrap_or_else(|| "on_paid".into()),
            "accountMappings": mappings.unwrap_or(json!({})),
            "connected": org_id.is_some()
        }))
        .into_response(),
        None => Json(json!({
            "provider": null,
            "enabled": false,
            "orgId": null,
            "syncMode": "on_paid",
            "accountMappings": {},
            "connected": false
        }))
        .into_response(),
    }
}

#[derive(Deserialize)]
pub struct PutSettings {
    pub provider: Option<String>,
    pub enabled: Option<bool>,
    #[serde(alias = "syncMode")]
    pub sync_mode: Option<String>,
    #[serde(alias = "accountMappings")]
    pub account_mappings: Option<serde_json::Value>,
}

async fn put_settings(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<PutSettings>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let _ = sqlx::query(
        r#"INSERT INTO accounting_sync_settings (tenant_id, provider, enabled, sync_mode, account_mappings)
           VALUES ($1, $2, COALESCE($3,false), COALESCE($4,'on_paid'), COALESCE($5,'{}'::jsonb))
           ON CONFLICT (tenant_id) DO UPDATE SET
             provider = COALESCE(EXCLUDED.provider, accounting_sync_settings.provider),
             enabled = COALESCE($3, accounting_sync_settings.enabled),
             sync_mode = COALESCE($4, accounting_sync_settings.sync_mode),
             account_mappings = COALESCE($5, accounting_sync_settings.account_mappings)"#,
    )
    .bind(&user.tenant_id)
    .bind(body.provider.as_deref())
    .bind(body.enabled)
    .bind(body.sync_mode.as_deref())
    .bind(body.account_mappings)
    .execute(&state.db)
    .await;
    get_settings(State(state), jar, headers).await.into_response()
}

async fn health(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let connected: bool = sqlx::query_scalar(
        "SELECT org_id IS NOT NULL FROM accounting_sync_settings WHERE tenant_id = $1",
    )
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten()
    .unwrap_or(false);
    Json(json!({
        "ok": true,
        "connected": connected,
        "xeroConfigured": !std::env::var("XERO_CLIENT_ID").unwrap_or_default().is_empty()
    }))
    .into_response()
}

async fn list_outbox(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let rows = sqlx::query_as::<_, (String, Option<String>, Option<String>, i32)>(
        r#"SELECT id, status, idempotency_key, COALESCE(attempts,0)
           FROM accounting_sync_outbox WHERE tenant_id = $1
           ORDER BY created_at DESC NULLS LAST LIMIT 50"#,
    )
    .bind(&user.tenant_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    Json(json!({
        "items": rows.into_iter().map(|(id, status, key, attempts)| json!({
            "id": id, "status": status, "idempotencyKey": key, "attempts": attempts
        })).collect::<Vec<_>>()
    }))
    .into_response()
}

async fn xero_start(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let client_id = std::env::var("XERO_CLIENT_ID").unwrap_or_default();
    let redirect = std::env::var("XERO_REDIRECT_URI").unwrap_or_default();
    if client_id.is_empty() || redirect.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "XERO_CLIENT_ID / XERO_REDIRECT_URI not configured"})),
        )
            .into_response();
    }
    let nonce = Uuid::new_v4().to_string();
    let state_token = format!("{}:xero:{}:{}", user.tenant_id, nonce, utc_now());
    let sig = short_hmac(&state.auth.jwt_secret, &state_token);
    let full_state = format!("{state_token}:{sig}");
    if let Some(mut redis) = state.redis.clone() {
        let key = format!("crm:oidc:state:{full_state}");
        let _: Result<(), _> = redis::cmd("SET")
            .arg(&key)
            .arg(&user.tenant_id)
            .arg("EX")
            .arg(600)
            .query_async(&mut redis)
            .await;
    }
    let scope = urlencoding::encode(
        "openid offline_access accounting.transactions accounting.contacts accounting.settings.read",
    );
    let url = format!(
        "https://login.xero.com/identity/connect/authorize?response_type=code&client_id={}&redirect_uri={}&scope={}&state={}",
        urlencoding::encode(&client_id),
        urlencoding::encode(&redirect),
        scope,
        urlencoding::encode(&full_state),
    );
    Json(json!({"url": url, "state": full_state})).into_response()
}

#[derive(Deserialize)]
pub struct OAuthCb {
    pub code: Option<String>,
    pub state: Option<String>,
    pub error: Option<String>,
}

async fn xero_callback(
    State(state): State<AppState>,
    Query(q): Query<OAuthCb>,
) -> impl IntoResponse {
    if q.error.is_some() {
        return Redirect::temporary("/accounting/settings?connected=0").into_response();
    }
    let Some(code) = q.code else {
        return Redirect::temporary("/accounting/settings?connected=0").into_response();
    };
    let Some(oauth_state) = q.state else {
        return Redirect::temporary("/accounting/settings?connected=0").into_response();
    };
    let parts: Vec<_> = oauth_state.split(':').collect();
    if parts.len() < 5 {
        return Redirect::temporary("/accounting/settings?connected=0").into_response();
    }
    let tenant_id = parts[0];
    let client_id = std::env::var("XERO_CLIENT_ID").unwrap_or_default();
    let client_secret = std::env::var("XERO_CLIENT_SECRET").unwrap_or_default();
    let redirect = std::env::var("XERO_REDIRECT_URI").unwrap_or_default();
    let http = reqwest::Client::new();
    let token_resp = http
        .post("https://identity.xero.com/connect/token")
        .basic_auth(&client_id, Some(&client_secret))
        .form(&[
            ("grant_type", "authorization_code"),
            ("code", code.as_str()),
            ("redirect_uri", redirect.as_str()),
        ])
        .send()
        .await;
    let Ok(resp) = token_resp else {
        return Redirect::temporary("/accounting/settings?connected=0").into_response();
    };
    let Ok(body) = resp.json::<serde_json::Value>().await else {
        return Redirect::temporary("/accounting/settings?connected=0").into_response();
    };
    let access = body
        .get("access_token")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let refresh = body
        .get("refresh_token")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if access.is_empty() {
        return Redirect::temporary("/accounting/settings?connected=0").into_response();
    }
    let connections = http
        .get("https://api.xero.com/connections")
        .bearer_auth(access)
        .send()
        .await;
    let org_id = if let Ok(r) = connections {
        r.json::<serde_json::Value>()
            .await
            .ok()
            .and_then(|v| v.as_array().cloned())
            .and_then(|arr| arr.first().cloned())
            .and_then(|o| o.get("tenantId").and_then(|x| x.as_str()).map(|s| s.to_string()))
    } else {
        None
    };
    let enc_access = encrypt_secret(access);
    let enc_refresh = encrypt_secret(refresh);
    let _ = sqlx::query(
        r#"INSERT INTO accounting_sync_settings
           (tenant_id, provider, enabled, org_id, access_token_encrypted, refresh_token_encrypted, sync_mode)
           VALUES ($1, 'xero', true, $2, $3, $4, 'on_paid')
           ON CONFLICT (tenant_id) DO UPDATE SET
             provider = 'xero', enabled = true, org_id = EXCLUDED.org_id,
             access_token_encrypted = EXCLUDED.access_token_encrypted,
             refresh_token_encrypted = EXCLUDED.refresh_token_encrypted"#,
    )
    .bind(tenant_id)
    .bind(org_id.as_deref())
    .bind(&enc_access)
    .bind(&enc_refresh)
    .execute(&state.db)
    .await;
    Redirect::temporary("/accounting/settings?connected=1").into_response()
}

async fn xero_disconnect(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let _ = sqlx::query(
        r#"UPDATE accounting_sync_settings SET
            enabled = false, org_id = NULL,
            access_token_encrypted = NULL, refresh_token_encrypted = NULL
           WHERE tenant_id = $1"#,
    )
    .bind(&user.tenant_id)
    .execute(&state.db)
    .await;
    Json(json!({"ok": true})).into_response()
}

async fn xero_webhook(headers: HeaderMap, body: axum::body::Bytes) -> impl IntoResponse {
    let key = std::env::var("XERO_WEBHOOK_KEY").unwrap_or_default();
    let sig = headers
        .get("x-xero-signature")
        .or_else(|| headers.get("X-Xero-Signature"))
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if !key.is_empty() {
        use base64::Engine;
        use hmac::{Hmac, Mac};
        type HmacSha256 = Hmac<Sha256>;
        if let Ok(mut mac) = HmacSha256::new_from_slice(key.as_bytes()) {
            mac.update(&body);
            let expected = base64::engine::general_purpose::STANDARD.encode(mac.finalize().into_bytes());
            if expected != sig {
                return (StatusCode::UNAUTHORIZED, Json(json!({"detail":"bad signature"})))
                    .into_response();
            }
        }
    }
    Json(json!({"ok": true})).into_response()
}

fn utc_now() -> i64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn short_hmac(secret: &str, msg: &str) -> String {
    use hmac::{Hmac, Mac};
    type HmacSha256 = Hmac<Sha256>;
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).expect("hmac");
    mac.update(msg.as_bytes());
    hex::encode(mac.finalize().into_bytes())[..16].to_string()
}

#[allow(dead_code)]
fn _decrypt_demo(s: &str) -> String {
    decrypt_secret(s).unwrap_or_default()
}
