//! Accounting settings + Xero OAuth + outbox enqueue/sync + webhooks.

use crate::routes::accounting_enqueue::{
    enqueue_sync, invoice_payload, maybe_enqueue_invoice, SyncTrigger,
};
use crate::routes::staff::require_staff;
use crate::state::AppState;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Redirect};
use axum::routing::{get, post};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use lcm_auth::{decrypt_secret, encrypt_secret};
use lcm_integrations::adapter_for_provider;
use serde::Deserialize;
use serde_json::json;
use sha2::Sha256;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/api/integrations/accounting/settings",
            get(get_settings).put(put_settings),
        )
        .route("/api/integrations/accounting/health", get(health))
        .route("/api/integrations/accounting/outbox", get(list_outbox))
        .route(
            "/api/integrations/accounting/outbox/{job_id}/retry",
            post(retry_outbox),
        )
        .route(
            "/api/integrations/accounting/sync/invoices/{invoice_id}",
            post(sync_invoice_manual),
        )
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
        .route(
            "/api/integrations/accounting/webhooks/xero",
            post(xero_webhook),
        )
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
    let mut rls = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let row: Option<(
        Option<String>,
        bool,
        Option<String>,
        Option<String>,
        Option<serde_json::Value>,
    )> = sqlx::query_as(
        r#"SELECT provider, COALESCE(enabled,false), org_id, sync_mode, account_mappings
           FROM accounting_sync_settings WHERE tenant_id = $1"#,
    )
    .bind(&user.tenant_id)
    .fetch_optional(&mut *rls)
    .await
    .ok()
    .flatten();
    match row {
        Some((provider, enabled, org_id, sync_mode, mappings)) => {
            let provider_s = provider.clone().unwrap_or_default();
            let connected = org_id.is_some() || provider_s == "fake";
            Json(json!({
                "provider": provider,
                "enabled": enabled,
                "orgId": org_id,
                "syncMode": sync_mode.unwrap_or_else(|| "on_paid".into()),
                "accountMappings": mappings.unwrap_or(json!({})),
                "connected": connected
            }))
            .into_response()
        }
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
    let mut rls = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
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
    .execute(&mut *rls)
    .await;
    if let Err(e) = rls.commit().await {
        return crate::routes::staff::rls_error(&e).into_response();
    }
    get_settings(State(state), jar, headers)
        .await
        .into_response()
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
    let row: Option<(Option<String>, bool, Option<String>, Option<String>)> = sqlx::query_as(
        r#"SELECT provider, COALESCE(enabled,false), org_id, access_token_encrypted
           FROM accounting_sync_settings WHERE tenant_id = $1"#,
    )
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    let (provider, enabled, org_id, token_enc) = row.unwrap_or((None, false, None, None));
    let provider = provider.unwrap_or_else(|| "none".into());
    let access = token_enc
        .as_deref()
        .and_then(|t| decrypt_secret(t).ok())
        .filter(|s| !s.is_empty());

    let adapter_health = adapter_for_provider(&provider, access, org_id.clone())
        .map(|a| a.healthcheck())
        .unwrap_or_else(|e| json!({"ok": false, "message": e.to_string()}));

    let connected = provider == "fake"
        || (provider == "xero" && org_id.is_some())
        || adapter_health
            .get("ok")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

    Json(json!({
        "ok": adapter_health.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) || provider == "fake",
        "connected": connected,
        "enabled": enabled,
        "provider": provider,
        "xeroConfigured": !std::env::var("XERO_CLIENT_ID").unwrap_or_default().is_empty(),
        "adapter": adapter_health,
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
    let mut rls = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let rows = sqlx::query_as::<_, (String, Option<String>, Option<String>, i32, Option<String>)>(
        r#"SELECT id, status, idempotency_key, COALESCE(attempts,0), event
           FROM accounting_sync_outbox WHERE tenant_id = $1
           ORDER BY created_at DESC NULLS LAST LIMIT 100"#,
    )
    .bind(&user.tenant_id)
    .fetch_all(&mut *rls)
    .await
    .unwrap_or_default();
    Json(json!({
        "items": rows.into_iter().map(|(id, status, key, attempts, event)| json!({
            "id": id, "status": status, "idempotencyKey": key, "attempts": attempts, "event": event
        })).collect::<Vec<_>>()
    }))
    .into_response()
}

async fn retry_outbox(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(job_id): Path<String>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let mut rls = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let n = sqlx::query(
        r#"UPDATE accounting_sync_outbox SET
             status = 'pending', next_retry_at = NOW(), last_error = NULL, updated_at = NOW()
           WHERE id = $1 AND tenant_id = $2 AND status IN ('dead','pending')"#,
    )
    .bind(&job_id)
    .bind(&user.tenant_id)
    .execute(&mut *rls)
    .await
    .map(|r| r.rows_affected())
    .unwrap_or(0);
    if let Err(e) = rls.commit().await {
        return crate::routes::staff::rls_error(&e).into_response();
    }
    if n == 0 {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail": "Outbox job not found"})),
        )
            .into_response();
    }
    Json(json!({"id": job_id, "status": "pending"})).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ManualSyncQ {
    /// Tally agent: which Tally company to post to (default company when absent).
    tally_company_id: Option<String>,
}

async fn sync_invoice_manual(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(invoice_id): Path<String>,
    Query(mq): Query<ManualSyncQ>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };

    let resolved_id: Option<String> = sqlx::query_scalar(
        r#"SELECT id FROM invoices
           WHERE tenant_id = $1 AND (id = $2 OR invoice_id = $2)
           LIMIT 1"#,
    )
    .bind(&user.tenant_id)
    .bind(&invoice_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    let Some(inv_id) = resolved_id else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail": "Invoice not found"})),
        )
            .into_response();
    };

    match maybe_enqueue_invoice(
        &state.db,
        &inv_id,
        &user.tenant_id,
        SyncTrigger::Manual,
        mq.tally_company_id
            .filter(|c| !c.trim().is_empty())
            .map(|c| json!({ "tallyCompanyId": c })),
    )
    .await
    {
        Ok(Some((job_id, status))) => Json(json!({
            "queued": true,
            "jobId": job_id,
            "status": status
        }))
        .into_response(),
        Ok(None) => {
            let settings: Option<(String, bool)> = sqlx::query_as(
                r#"SELECT COALESCE(provider,'none'), COALESCE(enabled,false)
                   FROM accounting_sync_settings WHERE tenant_id = $1"#,
            )
            .bind(&user.tenant_id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
            let (provider, enabled) = settings.unwrap_or(("none".into(), false));
            if !enabled || provider == "none" {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({"detail": "Enable accounting sync and choose a provider"})),
                )
                    .into_response();
            }
            let Some(payload) = invoice_payload(&state.db, &inv_id, &user.tenant_id).await else {
                return (
                    StatusCode::NOT_FOUND,
                    Json(json!({"detail": "Invoice not found"})),
                )
                    .into_response();
            };
            match enqueue_sync(
                &state.db,
                &user.tenant_id,
                "invoice.create",
                "invoice",
                &inv_id,
                payload,
                "manual",
            )
            .await
            {
                Ok(Some((job_id, status))) => Json(json!({
                    "queued": true,
                    "jobId": job_id,
                    "status": status
                }))
                .into_response(),
                Ok(None) => (
                    StatusCode::BAD_REQUEST,
                    Json(json!({"detail": "Unable to enqueue"})),
                )
                    .into_response(),
                Err(e) => (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(json!({"detail": e.to_string()})),
                )
                    .into_response(),
            }
        }
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response(),
    }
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
    if !(user.role == "admin"
        || user.role == "boss"
        || user.is_super_user
        || user.is_platform_admin)
    {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({"detail": "Only an admin can connect accounting software"})),
        )
            .into_response();
    }
    let full_state = crate::routes::accounting_ext::sign_oauth_state(
        &state.auth.jwt_secret,
        &user.tenant_id,
        "xero",
    );
    crate::routes::accounting_ext::remember_state(&state, &full_state).await;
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
    // The tenant comes from a signed, expiring, single-use state — never from an unverified string.
    let Some(tenant_id) = crate::routes::accounting_ext::verify_oauth_state(
        &state.auth.jwt_secret,
        &oauth_state,
        "xero",
    ) else {
        tracing::warn!("xero callback with invalid or expired state");
        return Redirect::temporary("/accounting/settings?connected=0").into_response();
    };
    if !crate::routes::accounting_ext::consume_state(&state, &oauth_state).await {
        return Redirect::temporary("/accounting/settings?connected=0").into_response();
    }
    let tenant_id = tenant_id.as_str();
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
            .and_then(|o| {
                o.get("tenantId")
                    .and_then(|x| x.as_str())
                    .map(|s| s.to_string())
            })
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
    let mut rls = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let _ = sqlx::query(
        r#"UPDATE accounting_sync_settings SET
            enabled = false, org_id = NULL,
            access_token_encrypted = NULL, refresh_token_encrypted = NULL
           WHERE tenant_id = $1"#,
    )
    .bind(&user.tenant_id)
    .execute(&mut *rls)
    .await;
    if let Err(e) = rls.commit().await {
        return crate::routes::staff::rls_error(&e).into_response();
    }
    Json(json!({"ok": true})).into_response()
}

async fn xero_webhook(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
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
            let expected =
                base64::engine::general_purpose::STANDARD.encode(mac.finalize().into_bytes());
            if expected != sig {
                return (
                    StatusCode::UNAUTHORIZED,
                    Json(json!({"detail":"bad signature"})),
                )
                    .into_response();
            }
        }
    }

    // Status enrichment only — mark CRM invoice Paid when Xero says AUTHORISED/PAID.
    let payload: serde_json::Value = serde_json::from_slice(&body).unwrap_or(json!({}));
    if let Some(events) = payload.get("events").and_then(|v| v.as_array()) {
        for ev in events {
            let resource_id = ev.get("resourceId").and_then(|v| v.as_str()).unwrap_or("");
            if resource_id.is_empty() {
                continue;
            }
            let local: Option<(String, String)> = sqlx::query_as(
                r#"SELECT local_id, tenant_id FROM accounting_remote_ids
                   WHERE provider = 'xero' AND entity_type = 'invoice' AND remote_id = $1
                   LIMIT 1"#,
            )
            .bind(resource_id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
            if let Some((local_id, tenant_id)) = local {
                let _ = sqlx::query(
                    r#"UPDATE invoices SET payment_status_code = 'Paid', updated_at = NOW()
                       WHERE id = $1 AND tenant_id = $2
                         AND COALESCE(payment_status_code,'') <> 'Paid'"#,
                )
                .bind(&local_id)
                .bind(&tenant_id)
                .execute(&state.db)
                .await;
            }
        }
    }

    Json(json!({"ok": true})).into_response()
}
