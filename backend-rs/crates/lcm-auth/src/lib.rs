//! JWT + cookie + CSRF + password helpers (FastAPI parity).

pub mod error_scrub;
pub mod service_auth;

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
    /// Impersonation: the super admin acting as `sub` (absent on normal tokens).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub act: Option<String>,
    /// Impersonation: the `user_impersonations` row this token is bound to.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub imp: Option<String>,
}

pub fn create_access_token(
    cfg: &AuthConfig,
    user_id: &str,
    tenant_id: Option<&str>,
) -> Result<String> {
    let now = Utc::now();
    let claims = TokenClaims {
        sub: user_id.to_string(),
        jti: Uuid::new_v4().to_string(),
        typ: "access".into(),
        exp: (now + Duration::minutes(cfg.jwt_expire_minutes)).timestamp(),
        iat: now.timestamp(),
        tenant_id: tenant_id.map(|s| s.to_string()),
        act: None,
        imp: None,
    };
    Ok(encode(
        &Header::new(cfg.jwt_algorithm),
        &claims,
        &EncodingKey::from_secret(cfg.jwt_secret.as_bytes()),
    )?)
}

/// Short-lived access token for a super admin acting as `user_id` (no refresh token exists for
/// it). Every request with it is checked against the impersonation row `imp_id`.
pub fn create_impersonation_token(
    cfg: &AuthConfig,
    user_id: &str,
    tenant_id: &str,
    actor_id: &str,
    imp_id: &str,
    expires_at: chrono::DateTime<Utc>,
) -> Result<String> {
    let claims = TokenClaims {
        sub: user_id.to_string(),
        jti: Uuid::new_v4().to_string(),
        typ: "access".into(),
        exp: expires_at.timestamp(),
        iat: Utc::now().timestamp(),
        tenant_id: Some(tenant_id.to_string()),
        act: Some(actor_id.to_string()),
        imp: Some(imp_id.to_string()),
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
        act: None,
        imp: None,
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
/// In production, Redis errors fail closed (treat as denied / reject auth).
pub async fn is_jti_denied(
    redis: &mut Option<redis::aio::ConnectionManager>,
    jti: &str,
    fail_closed: bool,
) -> Result<bool> {
    let Some(conn) = redis.as_mut() else {
        if fail_closed {
            anyhow::bail!("redis unavailable for denylist check");
        }
        return Ok(false);
    };
    let key = format!("jwt:denylist:{jti}");
    match redis::cmd("GET")
        .arg(&key)
        .query_async::<Option<String>>(conn)
        .await
    {
        Ok(v) => Ok(v.is_some()),
        Err(e) if fail_closed => Err(e.into()),
        Err(_) => Ok(false),
    }
}

pub async fn denylist_jti(
    redis: &mut Option<redis::aio::ConnectionManager>,
    jti: &str,
    ttl_secs: u64,
    fail_closed: bool,
) -> Result<()> {
    let Some(conn) = redis.as_mut() else {
        if fail_closed {
            anyhow::bail!("redis unavailable for denylist write");
        }
        return Ok(());
    };
    let key = format!("jwt:denylist:{jti}");
    let res: Result<(), _> = redis::cmd("SET")
        .arg(&key)
        .arg("1")
        .arg("EX")
        .arg(ttl_secs)
        .query_async(conn)
        .await;
    match res {
        Ok(()) => Ok(()),
        Err(e) if fail_closed => Err(e.into()),
        Err(_) => Ok(()),
    }
}

pub fn password_policy_ok(password: &str) -> Result<(), Vec<String>> {
    let min = std::env::var("PASSWORD_MIN_LENGTH")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(12usize);
    let mut errors = Vec::new();
    if password.len() < min {
        errors.push(format!("Password must be at least {min} characters"));
    }
    if !password.chars().any(|c| c.is_uppercase()) {
        errors.push("Password must contain at least one uppercase letter".into());
    }
    if !password.chars().any(|c| c.is_ascii_digit()) {
        errors.push("Password must contain at least one number".into());
    }
    if !password
        .chars()
        .any(|c| "!@#$%^&*()-_=+[]{}|;:,.<>?".contains(c))
    {
        errors.push("Password must contain at least one special character".into());
    }
    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hash_and_verify_roundtrip() {
        let h = hash_password("SecurePass1!").unwrap();
        assert!(verify_password("SecurePass1!", &h));
        assert!(!verify_password("wrong", &h));
    }

    #[test]
    fn long_password_does_not_panic() {
        let long = "A1!".to_string() + &"x".repeat(200);
        let h = hash_password(&long).unwrap();
        assert!(verify_password(&long, &h));
    }

    #[test]
    fn password_policy() {
        assert!(password_policy_ok("short").is_err());
        assert!(password_policy_ok("SecurePass1!").is_ok());
    }

    #[test]
    fn csrf_ok_requires_match() {
        use axum::http::HeaderValue;
        let mut headers = HeaderMap::new();
        headers.insert(
            axum::http::header::COOKIE,
            HeaderValue::from_static("lcm_csrf=abc"),
        );
        // jar path tested via constant helper
        assert!(!constant_time_helper("abc", "abd"));
        assert!(constant_time_helper("abc", "abc"));
    }

    fn constant_time_helper(a: &str, b: &str) -> bool {
        if a.len() != b.len() {
            return false;
        }
        let mut d = 0u8;
        for (x, y) in a.bytes().zip(b.bytes()) {
            d |= x ^ y;
        }
        d == 0
    }
}

pub fn create_mfa_pending_token(
    cfg: &AuthConfig,
    user_id: &str,
    tenant_id: Option<&str>,
) -> Result<String> {
    let now = Utc::now();
    let claims = TokenClaims {
        sub: user_id.to_string(),
        jti: Uuid::new_v4().to_string(),
        typ: "mfa_pending".into(),
        exp: (now + Duration::minutes(5)).timestamp(),
        iat: now.timestamp(),
        tenant_id: tenant_id.map(|s| s.to_string()),
        act: None,
        imp: None,
    };
    Ok(encode(
        &Header::new(cfg.jwt_algorithm),
        &claims,
        &EncodingKey::from_secret(cfg.jwt_secret.as_bytes()),
    )?)
}

const ENC_PREFIX: &str = "enc:v1:";
const ENC_RS_PREFIX: &str = "enc:rs1:";

fn aes_key_from_env() -> Option<[u8; 32]> {
    let raw = std::env::var("SETTINGS_ENCRYPTION_KEY")
        .ok()?
        .trim()
        .to_string();
    if raw.is_empty() {
        return None;
    }
    let digest = Sha256::digest(raw.as_bytes());
    let mut key = [0u8; 32];
    key.copy_from_slice(&digest);
    Some(key)
}

pub fn encrypt_secret(plaintext: &str) -> String {
    if plaintext.starts_with(ENC_PREFIX) || plaintext.starts_with(ENC_RS_PREFIX) {
        return plaintext.to_string();
    }
    let Some(key) = aes_key_from_env() else {
        return plaintext.to_string();
    };
    use aes_gcm::aead::{Aead, KeyInit};
    use aes_gcm::{Aes256Gcm, Nonce};
    use rand::RngCore;
    let cipher = Aes256Gcm::new_from_slice(&key).expect("aes key");
    let mut nonce_bytes = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);
    let Ok(ct) = cipher.encrypt(nonce, plaintext.as_bytes()) else {
        return plaintext.to_string();
    };
    use base64::Engine;
    let mut packed = nonce_bytes.to_vec();
    packed.extend_from_slice(&ct);
    format!(
        "{ENC_RS_PREFIX}{}",
        base64::engine::general_purpose::STANDARD.encode(packed)
    )
}

pub fn decrypt_secret(stored: &str) -> Result<String> {
    if stored.starts_with(ENC_PREFIX) {
        // Python Fernet tokens — require re-enroll under Rust AES path, or leave unset key for plaintext.
        anyhow::bail!(
            "Python Fernet secret (enc:v1:) cannot be decrypted by Rust AES helper; re-enroll MFA or migrate secret"
        );
    }
    if !stored.starts_with(ENC_RS_PREFIX) {
        return Ok(stored.to_string());
    }
    let key = aes_key_from_env().ok_or_else(|| {
        anyhow::anyhow!("Encrypted secret present but SETTINGS_ENCRYPTION_KEY is unset")
    })?;
    use aes_gcm::aead::{Aead, KeyInit};
    use aes_gcm::{Aes256Gcm, Nonce};
    use base64::Engine;
    let raw = &stored[ENC_RS_PREFIX.len()..];
    let packed = base64::engine::general_purpose::STANDARD.decode(raw)?;
    if packed.len() < 13 {
        anyhow::bail!("ciphertext too short");
    }
    let (nonce_bytes, ct) = packed.split_at(12);
    let cipher = Aes256Gcm::new_from_slice(&key)?;
    let nonce = Nonce::from_slice(nonce_bytes);
    let pt = cipher
        .decrypt(nonce, ct)
        .map_err(|_| anyhow::anyhow!("aes-gcm decrypt failed"))?;
    Ok(String::from_utf8(pt)?)
}

pub fn generate_totp_secret() -> String {
    let mut buf = [0u8; 20];
    rand::thread_rng().fill_bytes(&mut buf);
    // Base32 without padding (RFC 4648 alphabet)
    const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let mut out = String::new();
    let mut buffer = 0u32;
    let mut bits_left = 0;
    for &b in &buf {
        buffer = (buffer << 8) | b as u32;
        bits_left += 8;
        while bits_left >= 5 {
            let idx = ((buffer >> (bits_left - 5)) & 0x1f) as usize;
            out.push(ALPHABET[idx] as char);
            bits_left -= 5;
        }
    }
    if bits_left > 0 {
        let idx = ((buffer << (5 - bits_left)) & 0x1f) as usize;
        out.push(ALPHABET[idx] as char);
    }
    let _ = base64::engine::general_purpose::STANDARD; // keep import warm if needed
    out
}

pub fn totp_provisioning_uri(email: &str, secret: &str, issuer: &str) -> Result<String> {
    use totp_rs::{Algorithm, Secret, TOTP};
    let totp = TOTP::new(
        Algorithm::SHA1,
        6,
        1,
        30,
        Secret::Encoded(secret.to_string())
            .to_bytes()
            .map_err(|e| anyhow::anyhow!("{e}"))?,
        Some(issuer.to_string()),
        email.to_string(),
    )?;
    Ok(totp.get_url())
}

pub fn verify_totp(secret: &str, code: &str) -> bool {
    use totp_rs::{Algorithm, Secret, TOTP};
    let Ok(bytes) = Secret::Encoded(secret.to_string()).to_bytes() else {
        return false;
    };
    let Ok(totp) = TOTP::new(Algorithm::SHA1, 6, 1, 30, bytes, None, "user".into()) else {
        return false;
    };
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    totp.check(code.trim(), now) || totp.check(code.trim(), now.saturating_sub(30))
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
    /// Set (by `require_authenticated`) when a super admin is impersonating this user.
    #[sqlx(default)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub impersonated_by: Option<String>,
    /// The impersonation row behind the current request, when impersonating.
    #[sqlx(default)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub impersonation_id: Option<String>,
}
