//! JWT + cookie + CSRF + password helpers (FastAPI parity).

use anyhow::Result;
use axum::http::{header, HeaderMap, StatusCode};
use axum_extra::extract::cookie::CookieJar;
use chrono::{Duration, Utc};
use jsonwebtoken::{decode, encode, Algorithm, DecodingKey, EncodingKey, Header, Validation};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

pub const ACCESS_COOKIE: &str = "lcm_access";
pub const CSRF_COOKIE: &str = "lcm_csrf";
pub const REFRESH_COOKIE: &str = "lcm_refresh";
pub const CSRF_HEADER: &str = "X-CSRF-Token";

#[derive(Clone, Debug)]
pub struct AuthConfig {
    pub jwt_secret: String,
    pub jwt_algorithm: Algorithm,
    pub jwt_expire_minutes: i64,
    pub jwt_refresh_expire_days: i64,
    pub auth_cookie_enabled: bool,
    pub auth_cookie_secure: bool,
}

impl AuthConfig {
    pub fn from_env() -> Self {
        let env = std::env::var("ENVIRONMENT").unwrap_or_else(|_| "development".into());
        let secure = match std::env::var("AUTH_COOKIE_SECURE").ok().as_deref() {
            Some("true") | Some("1") => true,
            Some("false") | Some("0") => false,
            _ => env == "production",
        };
        Self {
            jwt_secret: std::env::var("JWT_SECRET").unwrap_or_else(|_| {
                "nF7xQ9Lm2Vw8ZaK5rP1HsD4YcE6tBjXuX8mK2qNpL4vYs9HcR7tDf1ZwEa5JuBgM".into()
            }),
            jwt_algorithm: Algorithm::HS256,
            jwt_expire_minutes: std::env::var("JWT_EXPIRE_MINUTES")
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(60),
            jwt_refresh_expire_days: std::env::var("JWT_REFRESH_EXPIRE_DAYS")
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(14),
            auth_cookie_enabled: std::env::var("AUTH_COOKIE_ENABLED")
                .map(|v| v != "false" && v != "0")
                .unwrap_or(true),
            auth_cookie_secure: secure,
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TokenClaims {
    pub sub: String,
    pub jti: String,
    pub typ: String,
    pub exp: i64,
    pub iat: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tenant_id: Option<String>,
}

pub fn create_access_token(cfg: &AuthConfig, user_id: &str, tenant_id: Option<&str>) -> Result<String> {
    let now = Utc::now();
    let claims = TokenClaims {
        sub: user_id.to_string(),
        jti: Uuid::new_v4().to_string(),
        typ: "access".into(),
        exp: (now + Duration::minutes(cfg.jwt_expire_minutes)).timestamp(),
        iat: now.timestamp(),
        tenant_id: tenant_id.map(|s| s.to_string()),
    };
    Ok(encode(
        &Header::new(cfg.jwt_algorithm),
        &claims,
        &EncodingKey::from_secret(cfg.jwt_secret.as_bytes()),
    )?)
}

pub fn create_refresh_token(cfg: &AuthConfig, user_id: &str) -> Result<String> {
    let now = Utc::now();
    let claims = TokenClaims {
        sub: user_id.to_string(),
        jti: Uuid::new_v4().to_string(),
        typ: "refresh".into(),
        exp: (now + Duration::days(cfg.jwt_refresh_expire_days)).timestamp(),
        iat: now.timestamp(),
        tenant_id: None,
    };
    Ok(encode(
        &Header::new(cfg.jwt_algorithm),
        &claims,
        &EncodingKey::from_secret(cfg.jwt_secret.as_bytes()),
    )?)
}

pub fn decode_token(cfg: &AuthConfig, token: &str) -> Result<TokenClaims> {
    let mut validation = Validation::new(cfg.jwt_algorithm);
    validation.validate_exp = true;
    let data = decode::<TokenClaims>(
        token,
        &DecodingKey::from_secret(cfg.jwt_secret.as_bytes()),
        &validation,
    )?;
    Ok(data.claims)
}

/// SHA-256 hex prehash then bcrypt — matches Python `hash_password`.
pub fn hash_password(password: &str) -> Result<String> {
    let pre = hex::encode(Sha256::digest(password.as_bytes()));
    Ok(bcrypt::hash(pre, 12)?)
}

pub fn verify_password(plain: &str, hashed: &str) -> bool {
    let pre = hex::encode(Sha256::digest(plain.as_bytes()));
    if bcrypt::verify(pre, hashed).unwrap_or(false) {
        return true;
    }
    // Legacy: bcrypt(plain) without SHA-256 wrap
    bcrypt::verify(plain, hashed).unwrap_or(false)
}

pub fn new_csrf_token() -> String {
    let mut buf = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut buf);
    data_encoding_base64url(&buf)
}

fn data_encoding_base64url(bytes: &[u8]) -> String {
    use base64::Engine;
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

pub fn extract_bearer(headers: &HeaderMap) -> Option<String> {
    let auth = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    let token = auth.strip_prefix("Bearer ")?;
    Some(token.to_string())
}

pub fn extract_access_token(headers: &HeaderMap, jar: &CookieJar) -> Option<String> {
    if let Some(t) = extract_bearer(headers) {
        return Some(t);
    }
    jar.get(ACCESS_COOKIE).map(|c| c.value().to_string())
}

/// Double-submit CSRF when cookie auth is used (Bearer skips CSRF).
pub fn csrf_ok(headers: &HeaderMap, jar: &CookieJar, used_cookie_auth: bool) -> bool {
    if !used_cookie_auth {
        return true;
    }
    if extract_bearer(headers).is_some() {
        return true;
    }
    let cookie = jar.get(CSRF_COOKIE).map(|c| c.value().to_string());
    let header = headers
        .get(CSRF_HEADER)
        .or_else(|| headers.get("x-csrf-token"))
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());
    match (cookie, header) {
        (Some(c), Some(h)) => !c.is_empty() && c == h,
        _ => false,
    }
}

pub fn set_auth_cookie_headers(
    cfg: &AuthConfig,
    access: &str,
    csrf: &str,
    refresh: Option<&str>,
) -> Vec<(String, String)> {
    let secure = if cfg.auth_cookie_secure {
        "; Secure"
    } else {
        ""
    };
    let max_age = cfg.jwt_expire_minutes * 60;
    let mut out = vec![
        (
            header::SET_COOKIE.to_string(),
            format!(
                "{ACCESS_COOKIE}={access}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age}{secure}"
            ),
        ),
        (
            header::SET_COOKIE.to_string(),
            format!("{CSRF_COOKIE}={csrf}; Path=/; SameSite=Lax; Max-Age={max_age}{secure}"),
        ),
    ];
    if let Some(r) = refresh {
        let refresh_age = cfg.jwt_refresh_expire_days * 86400;
        out.push((
            header::SET_COOKIE.to_string(),
            format!(
                "{REFRESH_COOKIE}={r}; Path=/; HttpOnly; SameSite=Lax; Max-Age={refresh_age}{secure}"
            ),
        ));
    }
    out
}

pub fn clear_auth_cookie_headers(cfg: &AuthConfig) -> Vec<(String, String)> {
    let secure = if cfg.auth_cookie_secure {
        "; Secure"
    } else {
        ""
    };
    [ACCESS_COOKIE, CSRF_COOKIE, REFRESH_COOKIE]
        .into_iter()
        .map(|name| {
            (
                header::SET_COOKIE.to_string(),
                format!("{name}=; Path=/; Max-Age=0; SameSite=Lax{secure}"),
            )
        })
        .collect()
}

#[derive(Debug, thiserror::Error)]
pub enum AuthError {
    #[error("unauthorized")]
    Unauthorized,
    #[error("forbidden")]
    Forbidden,
    #[error("csrf")]
    Csrf,
}

impl AuthError {
    pub fn status(&self) -> StatusCode {
        match self {
            Self::Unauthorized => StatusCode::UNAUTHORIZED,
            Self::Forbidden => StatusCode::FORBIDDEN,
            Self::Csrf => StatusCode::FORBIDDEN,
        }
    }
}

/// Redis JTI denylist (logout).
pub async fn is_jti_denied(redis: &mut redis::aio::ConnectionManager, jti: &str) -> Result<bool> {
    let key = format!("jwt:denylist:{jti}");
    let v: Option<String> = redis::cmd("GET").arg(&key).query_async(redis).await?;
    Ok(v.is_some())
}

pub async fn denylist_jti(
    redis: &mut redis::aio::ConnectionManager,
    jti: &str,
    ttl_secs: u64,
) -> Result<()> {
    let key = format!("jwt:denylist:{jti}");
    let _: () = redis::cmd("SET")
        .arg(&key)
        .arg("1")
        .arg("EX")
        .arg(ttl_secs)
        .query_async(redis)
        .await?;
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct UserRow {
    pub id: String,
    pub tenant_id: String,
    pub email: String,
    pub name: Option<String>,
    pub role: String,
    pub hashed_password: Option<String>,
    pub is_super_user: bool,
    pub is_platform_admin: bool,
    pub client_id: Option<String>,
    pub must_change_password: bool,
}
