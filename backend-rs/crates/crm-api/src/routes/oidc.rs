//! OIDC SSO start + callback (email match, no JIT user create).

//! OIDC SSO start + callback (email match, no JIT user create).

use crate::state::AppState;
use axum::extract::{Query, State};
use axum::http::{HeaderValue, StatusCode};
use axum::response::{IntoResponse, Redirect};
use axum::routing::get;
use axum::{Json, Router};
use lcm_auth::{
    create_access_token, create_refresh_token, new_csrf_token, set_auth_cookie_headers, UserRow,
};
use lcm_tenant::RequestTenant;
use serde::Deserialize;
use serde_json::json;
use uuid::Uuid;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/auth/oidc/start", get(oidc_start))
        .route("/api/auth/oidc/callback", get(oidc_callback))
}

#[derive(Deserialize)]
pub struct StartQuery {
    #[allow(dead_code)]
    pub redirect: Option<String>,
}

async fn oidc_start(
    State(state): State<AppState>,
    tenant: RequestTenant,
    Query(_q): Query<StartQuery>,
) -> impl IntoResponse {
    let row: Option<(String, String, Option<String>, Option<String>, bool)> = sqlx::query_as(
        r#"SELECT issuer, client_id, client_secret_encrypted, scopes, COALESCE(enabled,false)
           FROM tenant_identity_providers tip
           JOIN tenants t ON t.id = tip.tenant_id
           WHERE lower(t.slug) = lower($1)
           LIMIT 1"#,
    )
    .bind(&tenant.slug)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    let Some((issuer, client_id, _secret, scopes, enabled)) = row else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "SSO not configured for tenant"})),
        )
            .into_response();
    };
    if !enabled {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "SSO disabled"})),
        )
            .into_response();
    }
    let root = std::env::var("ROOT_URL").unwrap_or_else(|_| "http://127.0.0.1:5173".into());
    let redirect_uri = format!("{}/api/auth/oidc/callback", root.trim_end_matches('/'));
    let state_id = Uuid::new_v4().to_string();
    if let Some(mut redis) = state.redis.clone() {
        let key = format!("crm:oidc:state:{state_id}");
        let payload = json!({"slug": tenant.slug, "issuer": issuer}).to_string();
        let _: Result<(), _> = redis::cmd("SET")
            .arg(&key)
            .arg(payload)
            .arg("EX")
            .arg(600)
            .query_async(&mut redis)
            .await;
    }
    let scope = scopes.unwrap_or_else(|| "openid email profile".into());
    let url = format!(
        "{}/authorize?response_type=code&client_id={}&redirect_uri={}&scope={}&state={}",
        issuer.trim_end_matches('/'),
        urlencoding::encode(&client_id),
        urlencoding::encode(&redirect_uri),
        urlencoding::encode(&scope),
        urlencoding::encode(&state_id),
    );
    // Prefer discovery authorize endpoint when issuer is a base URL without /authorize
    let url = if issuer.contains("/authorize") {
        format!(
            "{}?response_type=code&client_id={}&redirect_uri={}&scope={}&state={}",
            issuer,
            urlencoding::encode(&client_id),
            urlencoding::encode(&redirect_uri),
            urlencoding::encode(&scope),
            urlencoding::encode(&state_id),
        )
    } else {
        url
    };
    Json(json!({"url": url})).into_response()
}

#[derive(Deserialize)]
pub struct CbQuery {
    pub code: Option<String>,
    pub state: Option<String>,
    pub error: Option<String>,
}

async fn oidc_callback(
    State(state): State<AppState>,
    Query(q): Query<CbQuery>,
) -> impl IntoResponse {
    if q.error.is_some() || q.code.is_none() || q.state.is_none() {
        return Redirect::temporary("/login?sso=error").into_response();
    }
    let state_id = q.state.unwrap();
    let code = q.code.unwrap();
    let meta = if let Some(mut redis) = state.redis.clone() {
        let key = format!("crm:oidc:state:{state_id}");
        let v: Option<String> = redis::cmd("GET")
            .arg(&key)
            .query_async(&mut redis)
            .await
            .ok();
        let _: Result<(), _> = redis::cmd("DEL").arg(&key).query_async(&mut redis).await;
        v.and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
    } else {
        None
    };
    let Some(meta) = meta else {
        return Redirect::temporary("/login?sso=expired").into_response();
    };
    let slug = meta
        .get("slug")
        .and_then(|v| v.as_str())
        .unwrap_or("default");
    let issuer = meta.get("issuer").and_then(|v| v.as_str()).unwrap_or("");

    let idp: Option<(String, Option<String>, Option<String>)> = sqlx::query_as(
        r#"SELECT tip.client_id, tip.client_secret_encrypted, tip.issuer
           FROM tenant_identity_providers tip
           JOIN tenants t ON t.id = tip.tenant_id
           WHERE lower(t.slug) = lower($1) LIMIT 1"#,
    )
    .bind(slug)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    let Some((client_id, secret_enc, issuer_db)) = idp else {
        return Redirect::temporary("/login?sso=config").into_response();
    };
    let issuer = if issuer.is_empty() {
        issuer_db.as_deref().unwrap_or("")
    } else {
        issuer
    };
    let secret = lcm_auth::decrypt_secret(secret_enc.as_deref().unwrap_or("")).unwrap_or_default();
    let root = std::env::var("ROOT_URL").unwrap_or_else(|_| "http://127.0.0.1:5173".into());
    let redirect_uri = format!("{}/api/auth/oidc/callback", root.trim_end_matches('/'));
    let token_url = format!("{}/token", issuer.trim_end_matches('/'));
    let http = reqwest::Client::new();
    let token_resp = http
        .post(&token_url)
        .form(&[
            ("grant_type", "authorization_code"),
            ("code", code.as_str()),
            ("redirect_uri", redirect_uri.as_str()),
            ("client_id", client_id.as_str()),
            ("client_secret", secret.as_str()),
        ])
        .send()
        .await;
    let Ok(resp) = token_resp else {
        return Redirect::temporary("/login?sso=token").into_response();
    };
    let Ok(body) = resp.json::<serde_json::Value>().await else {
        return Redirect::temporary("/login?sso=token").into_response();
    };
    let id_token = body.get("id_token").and_then(|v| v.as_str()).unwrap_or("");
    // Minimal JWT payload decode (no sig verify in MVP — production should validate JWKS)
    let email = id_token
        .split('.')
        .nth(1)
        .and_then(|p| {
            use base64::Engine;
            base64::engine::general_purpose::URL_SAFE_NO_PAD
                .decode(p)
                .ok()
                .or_else(|| base64::engine::general_purpose::URL_SAFE.decode(p).ok())
        })
        .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
        .and_then(|v| {
            v.get("email")
                .or_else(|| v.get("preferred_username"))
                .and_then(|e| e.as_str())
                .map(|s| s.to_string())
        });
    let Some(email) = email else {
        return Redirect::temporary("/login?sso=email").into_response();
    };
    let tid: Option<(String,)> =
        sqlx::query_as("SELECT id FROM tenants WHERE lower(slug) = lower($1)")
            .bind(slug)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
    let Some((tenant_id,)) = tid else {
        return Redirect::temporary("/login?sso=tenant").into_response();
    };
    let user: Option<UserRow> = sqlx::query_as(
        r#"
        SELECT id, COALESCE(tenant_id, '') AS tenant_id, email, name, role, hashed_password,
               COALESCE(is_super_user, false) AS is_super_user,
               COALESCE(is_platform_admin, false) AS is_platform_admin,
               client_id, COALESCE(must_change_password, false) AS must_change_password
        FROM users WHERE tenant_id = $1 AND lower(email) = lower($2) LIMIT 1
        "#,
    )
    .bind(&tenant_id)
    .bind(&email)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    let Some(user) = user else {
        return Redirect::temporary("/login?sso=nouser").into_response();
    };
    let Ok(access) = create_access_token(&state.auth, &user.id, Some(&user.tenant_id)) else {
        return Redirect::temporary("/login?sso=token").into_response();
    };
    let refresh = create_refresh_token(&state.auth, &user.id).ok();
    let csrf = new_csrf_token();
    let mut response = Redirect::temporary("/").into_response();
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
