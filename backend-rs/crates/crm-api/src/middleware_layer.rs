//! Production security middleware: CSRF, rate limits, security headers, CORS helpers.

use axum::body::Body;
use axum::extract::Request;
use axum::http::{header, HeaderMap, HeaderName, HeaderValue, Method, StatusCode};
use axum::response::Response;
use futures::future::BoxFuture;
use lcm_auth::{extract_bearer, ACCESS_COOKIE, CSRF_COOKIE, CSRF_HEADER};
use std::collections::HashMap;
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::{Duration, Instant};
use tokio::sync::Mutex;
use tower::{Layer, Service};

const WEAK_JWT_PREFIXES: &[&str] = &["change-me", "dev-only", "secret", "password"];

/// Fail-fast production configuration checks (Python config.py parity).
pub fn assert_production_ready() -> Result<(), String> {
    let env = std::env::var("ENVIRONMENT").unwrap_or_else(|_| "development".into());
    if env != "production" {
        return Ok(());
    }

    let jwt = std::env::var("JWT_SECRET").unwrap_or_default();
    if jwt.len() < 32 {
        return Err("JWT_SECRET must be at least 32 characters in production".into());
    }
    let lower = jwt.to_lowercase();
    if WEAK_JWT_PREFIXES.iter().any(|p| lower.starts_with(p))
        || jwt.contains("nF7xQ9Lm2Vw8ZaK5rP1HsD4YcE6tBjXu")
    {
        return Err("JWT_SECRET must not use a known weak/default value in production".into());
    }

    let cors = std::env::var("CORS_ORIGINS").unwrap_or_default();
    if cors.trim() == "*" || cors.contains("*") && !cors.contains('.') {
        return Err("CORS_ORIGINS must not be wildcard in production".into());
    }

    if std::env::var("AUTH_ALLOW_EMAIL_ONLY").ok().as_deref() == Some("true") {
        return Err("AUTH_ALLOW_EMAIL_ONLY must be false in production".into());
    }

    let redis = std::env::var("REDIS_URL").unwrap_or_default();
    if redis.is_empty() {
        return Err("REDIS_URL is required in production (JWT denylist fail-closed)".into());
    }

    // Finding H6: without this key tenant secrets (Brevo keys, OAuth tokens, MFA seeds) are
    // stored in plaintext. Warn loudly today; set REQUIRE_SETTINGS_ENCRYPTION_KEY=true once the
    // key is provisioned to make it a hard startup failure.
    let enc = std::env::var("SETTINGS_ENCRYPTION_KEY").unwrap_or_default();
    if enc.trim().len() < 32 {
        if std::env::var("REQUIRE_SETTINGS_ENCRYPTION_KEY")
            .ok()
            .as_deref()
            == Some("true")
        {
            return Err("SETTINGS_ENCRYPTION_KEY (>= 32 chars) is required in production".into());
        }
        tracing::error!(
            "SETTINGS_ENCRYPTION_KEY is unset or short: tenant secrets will be stored UNENCRYPTED. \
             Generate one with `openssl rand -base64 48`."
        );
    }

    Ok(())
}

pub fn csrf_path_exempt(path: &str) -> bool {
    if path.starts_with("/api/public") {
        return true;
    }
    matches!(
        path,
        "/api/auth/login" | "/api/auth/refresh" | "/api/app/invites/activate"
    ) || path.starts_with("/api/billing/webhooks/")
        || path.starts_with("/api/payments/webhooks/")
        || path.starts_with("/api/integrations/customs/webhooks/")
        || path.starts_with("/api/integrations/webhooks/")
        || path.starts_with("/api/integrations/accounting/webhooks/")
        || (path.starts_with("/api/integrations/accounting/oauth/") && path.ends_with("/callback"))
        || path.starts_with("/api/auth/oidc/")
        || path.starts_with("/api/webhooks/")
        || path.starts_with("/api/app/inbound/")
        || path.starts_with("/api/v1")
}

pub fn constant_time_eq(a: &str, b: &str) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.bytes().zip(b.bytes()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn csrf_request_ok(method: &Method, path: &str, headers: &HeaderMap) -> bool {
    if matches!(*method, Method::GET | Method::HEAD | Method::OPTIONS) {
        return true;
    }
    if csrf_path_exempt(path) {
        return true;
    }
    if extract_bearer(headers).is_some() {
        return true;
    }
    // Parse Cookie header for access + csrf
    let cookie_header = headers
        .get(header::COOKIE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let mut access = None;
    let mut csrf_cookie = None;
    for part in cookie_header.split(';') {
        let part = part.trim();
        if let Some(v) = part.strip_prefix(&format!("{ACCESS_COOKIE}=")) {
            access = Some(v);
        } else if let Some(v) = part.strip_prefix(&format!("{CSRF_COOKIE}=")) {
            csrf_cookie = Some(v);
        }
    }
    if access.is_none() {
        return true; // no cookie session
    }
    let csrf_header = headers
        .get(CSRF_HEADER)
        .or_else(|| headers.get("x-csrf-token"))
        .and_then(|v| v.to_str().ok());
    match (csrf_cookie, csrf_header) {
        (Some(c), Some(h)) => constant_time_eq(c, h),
        _ => false,
    }
}

#[derive(Clone)]
pub struct SecurityHeadersLayer {
    pub environment: String,
    pub enable_hsts: bool,
}

impl<S> Layer<S> for SecurityHeadersLayer {
    type Service = SecurityHeadersService<S>;

    fn layer(&self, inner: S) -> Self::Service {
        SecurityHeadersService {
            inner,
            environment: self.environment.clone(),
            enable_hsts: self.enable_hsts,
        }
    }
}

#[derive(Clone)]
pub struct SecurityHeadersService<S> {
    inner: S,
    environment: String,
    enable_hsts: bool,
}

impl<S> Service<Request> for SecurityHeadersService<S>
where
    S: Service<Request, Response = Response> + Send + 'static,
    S::Future: Send + 'static,
{
    type Response = S::Response;
    type Error = S::Error;
    type Future = BoxFuture<'static, Result<Self::Response, Self::Error>>;

    fn poll_ready(&mut self, cx: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        self.inner.poll_ready(cx)
    }

    fn call(&mut self, req: Request) -> Self::Future {
        let path = req.uri().path().to_string();
        let request_id = req
            .headers()
            .get("x-request-id")
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string())
            .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
        let env = self.environment.clone();
        let hsts = self.enable_hsts;
        let fut = self.inner.call(req);
        Box::pin(async move {
            let mut res = fut.await?;
            let headers = res.headers_mut();
            headers.insert(
                HeaderName::from_static("x-request-id"),
                HeaderValue::from_str(&request_id).unwrap_or(HeaderValue::from_static("invalid")),
            );
            headers.insert(
                HeaderName::from_static("x-frame-options"),
                HeaderValue::from_static("DENY"),
            );
            headers.insert(
                HeaderName::from_static("x-content-type-options"),
                HeaderValue::from_static("nosniff"),
            );
            headers.insert(
                HeaderName::from_static("referrer-policy"),
                HeaderValue::from_static("strict-origin-when-cross-origin"),
            );
            headers.insert(
                HeaderName::from_static("permissions-policy"),
                HeaderValue::from_static(
                    "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()",
                ),
            );
            let csp = if path.starts_with("/docs") || path.starts_with("/redoc") {
                "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data: https:; font-src 'self' https://cdn.jsdelivr.net data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'"
            } else {
                "default-src 'none'; frame-ancestors 'none'; base-uri 'self'"
            };
            headers.insert(
                HeaderName::from_static("content-security-policy"),
                HeaderValue::from_static(csp),
            );
            if hsts && env == "production" {
                headers.insert(
                    HeaderName::from_static("strict-transport-security"),
                    HeaderValue::from_static("max-age=31536000; includeSubDomains; preload"),
                );
            }
            Ok(res)
        })
    }
}

#[derive(Clone)]
pub struct CsrfLayer;

impl<S> Layer<S> for CsrfLayer {
    type Service = CsrfService<S>;

    fn layer(&self, inner: S) -> Self::Service {
        CsrfService { inner }
    }
}

#[derive(Clone)]
pub struct CsrfService<S> {
    inner: S,
}

impl<S> Service<Request> for CsrfService<S>
where
    S: Service<Request, Response = Response> + Send + 'static,
    S::Future: Send + 'static,
{
    type Response = Response;
    type Error = S::Error;
    type Future = BoxFuture<'static, Result<Self::Response, Self::Error>>;

    fn poll_ready(&mut self, cx: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        self.inner.poll_ready(cx)
    }

    fn call(&mut self, req: Request) -> Self::Future {
        let method = req.method().clone();
        let path = req.uri().path().to_string();
        let headers = req.headers().clone();
        if !csrf_request_ok(&method, &path, &headers) {
            let body = Body::from(r#"{"detail":"CSRF validation failed"}"#);
            let mut res = Response::new(body);
            *res.status_mut() = StatusCode::FORBIDDEN;
            res.headers_mut().insert(
                header::CONTENT_TYPE,
                HeaderValue::from_static("application/json"),
            );
            return Box::pin(async move { Ok(res) });
        }
        let fut = self.inner.call(req);
        Box::pin(fut)
    }
}

#[derive(Clone, Debug)]
pub struct RateLimitConfig {
    pub enabled: bool,
    pub general_requests: u32,
    pub general_window_secs: u64,
    pub login_attempts: u32,
    pub login_window_secs: u64,
    pub trust_forwarded_for: bool,
}

impl RateLimitConfig {
    pub fn from_env() -> Self {
        Self {
            enabled: std::env::var("RATE_LIMIT_ENABLED")
                .map(|v| v != "false" && v != "0")
                .unwrap_or(true),
            general_requests: env_u32("RATE_LIMIT_GENERAL_REQUESTS", 100),
            general_window_secs: env_u64("RATE_LIMIT_GENERAL_WINDOW_SECONDS", 60),
            login_attempts: env_u32("RATE_LIMIT_LOGIN_ATTEMPTS", 5),
            login_window_secs: env_u64("RATE_LIMIT_LOGIN_WINDOW_MINUTES", 15) * 60,
            trust_forwarded_for: std::env::var("TRUST_FORWARDED_FOR")
                .map(|v| v == "true" || v == "1")
                .unwrap_or_else(|_| {
                    std::env::var("ENVIRONMENT").unwrap_or_default() == "production"
                }),
        }
    }
}

fn env_u32(key: &str, default: u32) -> u32 {
    std::env::var(key)
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(default)
}

fn env_u64(key: &str, default: u64) -> u64 {
    std::env::var(key)
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(default)
}

/// Number of reverse proxies in front of the API that append to `X-Forwarded-For`.
/// `1` = web nginx only (local/prod compose); `2` = host TLS nginx → web nginx (VPS deploy).
fn trusted_proxy_hops() -> usize {
    std::env::var("TRUSTED_PROXY_HOPS")
        .ok()
        .and_then(|s| s.trim().parse::<usize>().ok())
        .filter(|n| *n >= 1)
        .unwrap_or(1)
}

/// Resolve the client IP for rate limiting / allowlists.
///
/// Security finding H2: the left-most `X-Forwarded-For` entry is client-controlled (nginx's
/// `$proxy_add_x_forwarded_for` *appends* to whatever the caller sent), so it must never be
/// trusted. We take the entry written by the outermost trusted proxy — counted from the right
/// using `TRUSTED_PROXY_HOPS` — and fall back to `X-Real-IP` (set by our nginx from
/// `$remote_addr`).
pub fn client_ip(headers: &HeaderMap, trust_xff: bool) -> String {
    client_ip_with_hops(headers, trust_xff, trusted_proxy_hops())
}

pub fn client_ip_with_hops(headers: &HeaderMap, trust_xff: bool, hops: usize) -> String {
    if trust_xff {
        if let Some(xff) = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok()) {
            let parts: Vec<&str> = xff
                .split(',')
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .collect();
            if !parts.is_empty() {
                let idx = parts.len().saturating_sub(hops.max(1));
                return parts[idx].to_string();
            }
        }
        if let Some(real) = headers
            .get("x-real-ip")
            .and_then(|v| v.to_str().ok())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return real.to_string();
        }
    }
    "unknown".into()
}

/// Upper bound on tracked rate-limit keys per process; expired windows are pruned past this.
const RATE_LIMIT_MAX_KEYS: usize = 50_000;

#[derive(Clone, Default)]
struct WindowCounter {
    count: u32,
    window_start: Option<Instant>,
}

#[derive(Clone)]
pub struct RateLimitLayer {
    pub config: RateLimitConfig,
    store: Arc<Mutex<HashMap<String, WindowCounter>>>,
    redis: Option<redis::aio::ConnectionManager>,
}

impl RateLimitLayer {
    pub fn new(config: RateLimitConfig) -> Self {
        Self {
            config,
            store: Arc::new(Mutex::new(HashMap::new())),
            redis: None,
        }
    }

    /// Share counters across API instances through Redis (fixed window, `INCR` + `EXPIRE NX`).
    /// Falls back to the in-process counter when Redis is unavailable.
    pub fn with_redis(mut self, redis: Option<redis::aio::ConnectionManager>) -> Self {
        self.redis = redis;
        self
    }
}

/// Fixed-window hit counter in Redis. `None` when Redis is not configured or errors.
pub async fn redis_window_hit(
    redis: &Option<redis::aio::ConnectionManager>,
    key: &str,
    window_secs: u64,
) -> Option<u64> {
    let mut conn = redis.clone()?;
    let res: Result<(u64, i64), _> = redis::pipe()
        .atomic()
        .cmd("INCR")
        .arg(key)
        .cmd("EXPIRE")
        .arg(key)
        .arg(window_secs.max(1))
        .arg("NX")
        .query_async(&mut conn)
        .await;
    match res {
        Ok((n, _)) => Some(n),
        Err(e) => {
            tracing::warn!(error = %e, "rate limit: redis unavailable, using local counter");
            None
        }
    }
}

impl<S> Layer<S> for RateLimitLayer {
    type Service = RateLimitService<S>;

    fn layer(&self, inner: S) -> Self::Service {
        RateLimitService {
            inner,
            config: self.config.clone(),
            store: self.store.clone(),
            redis: self.redis.clone(),
        }
    }
}

#[derive(Clone)]
pub struct RateLimitService<S> {
    inner: S,
    config: RateLimitConfig,
    store: Arc<Mutex<HashMap<String, WindowCounter>>>,
    redis: Option<redis::aio::ConnectionManager>,
}

impl<S> Service<Request> for RateLimitService<S>
where
    S: Service<Request, Response = Response> + Send + 'static,
    S::Future: Send + 'static,
{
    type Response = Response;
    type Error = S::Error;
    type Future = BoxFuture<'static, Result<Self::Response, Self::Error>>;

    fn poll_ready(&mut self, cx: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        self.inner.poll_ready(cx)
    }

    fn call(&mut self, req: Request) -> Self::Future {
        // Signed service-to-service calls (/internal/v1, HMAC-verified per request) are not
        // throttled per IP: lead-ingest legitimately sends bursts from one address.
        if !self.config.enabled || req.uri().path().starts_with("/internal/") {
            let fut = self.inner.call(req);
            return Box::pin(fut);
        }
        let path = req.uri().path().to_string();
        let method = req.method().clone();
        let ip = client_ip(req.headers(), self.config.trust_forwarded_for);
        let (limit, window) = if method == Method::POST && path == "/api/auth/login" {
            (self.config.login_attempts, self.config.login_window_secs)
        } else {
            (
                self.config.general_requests,
                self.config.general_window_secs,
            )
        };
        let key = format!("{ip}:{path}:{method}");
        let store = self.store.clone();
        let redis = self.redis.clone();
        let fut_inner = self.inner.call(req);
        Box::pin(async move {
            let shared = redis_window_hit(&redis, &format!("crm:rl:{key}"), window).await;
            if let Some(n) = shared {
                if n > u64::from(limit) {
                    return Ok(too_many(window));
                }
            } else {
                let mut map = store.lock().await;
                let now = Instant::now();
                if map.len() >= RATE_LIMIT_MAX_KEYS {
                    // Bound memory: drop every key whose window has elapsed.
                    map.retain(|_, c| {
                        c.window_start
                            .is_some_and(|w| now.duration_since(w) <= Duration::from_secs(window))
                    });
                    if map.len() >= RATE_LIMIT_MAX_KEYS {
                        map.clear();
                    }
                }
                let entry = map.entry(key).or_default();
                let start = entry.window_start.get_or_insert(now);
                if now.duration_since(*start) > Duration::from_secs(window) {
                    entry.count = 0;
                    entry.window_start = Some(now);
                }
                entry.count += 1;
                if entry.count > limit {
                    return Ok(too_many(window));
                }
            }
            fut_inner.await
        })
    }
}

fn too_many(window_secs: u64) -> Response {
    let body = Body::from(r#"{"detail":"Rate limit exceeded. Please try again later."}"#);
    let mut res = Response::new(body);
    *res.status_mut() = StatusCode::TOO_MANY_REQUESTS;
    res.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json"),
    );
    if let Ok(v) = HeaderValue::from_str(&window_secs.to_string()) {
        res.headers_mut().insert(header::RETRY_AFTER, v);
    }
    res
}

pub fn build_cors_layer() -> tower_http::cors::CorsLayer {
    use axum::http::{HeaderValue, Method};
    use tower_http::cors::{AllowOrigin, CorsLayer};

    let env = std::env::var("ENVIRONMENT").unwrap_or_else(|_| "development".into());
    let origins = std::env::var("CORS_ORIGINS").unwrap_or_default();
    if env == "production" || (!origins.is_empty() && origins != "*") {
        let list: Vec<HeaderValue> = origins
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .filter_map(|s| HeaderValue::from_str(s).ok())
            .collect();
        return CorsLayer::new()
            .allow_origin(AllowOrigin::list(list))
            .allow_methods([
                Method::GET,
                Method::POST,
                Method::PUT,
                Method::PATCH,
                Method::DELETE,
                Method::OPTIONS,
            ])
            .allow_headers([
                header::AUTHORIZATION,
                header::CONTENT_TYPE,
                HeaderName::from_static("x-csrf-token"),
                HeaderName::from_static("x-tenant-slug"),
                HeaderName::from_static("x-request-id"),
            ])
            // Lets a cross-origin front end read the undo id returned by DELETE.
            .expose_headers([HeaderName::from_static("x-undo-id")])
            .allow_credentials(true);
    }
    // Dev only
    CorsLayer::new()
        .allow_origin(tower_http::cors::Any)
        .allow_methods(tower_http::cors::Any)
        .allow_headers(tower_http::cors::Any)
        .expose_headers([HeaderName::from_static("x-undo-id")])
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    #[test]
    fn csrf_exempt_login() {
        assert!(csrf_path_exempt("/api/auth/login"));
        assert!(!csrf_path_exempt("/api/clients"));
    }

    #[test]
    fn constant_time_eq_works() {
        assert!(constant_time_eq("abc", "abc"));
        assert!(!constant_time_eq("abc", "abd"));
    }

    #[test]
    fn csrf_bearer_skips() {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::AUTHORIZATION,
            HeaderValue::from_static("Bearer abc"),
        );
        assert!(csrf_request_ok(&Method::POST, "/api/clients", &headers));
        assert!(csrf_request_ok(
            &Method::POST,
            "/api/doc-extract/jobs",
            &headers
        ));
    }

    #[test]
    fn csrf_cookie_post_requires_header() {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::COOKIE,
            HeaderValue::from_static("lcm_access=tok; lcm_csrf=csrfval"),
        );
        assert!(!csrf_request_ok(
            &Method::POST,
            "/api/doc-extract/jobs",
            &headers
        ));
        headers.insert("x-csrf-token", HeaderValue::from_static("csrfval"));
        assert!(csrf_request_ok(
            &Method::POST,
            "/api/doc-extract/jobs",
            &headers
        ));
    }
}

#[cfg(test)]
mod client_ip_tests {
    use super::*;

    fn h(xff: &str) -> HeaderMap {
        let mut m = HeaderMap::new();
        m.insert("x-forwarded-for", HeaderValue::from_str(xff).unwrap());
        m
    }

    #[test]
    fn spoofed_leftmost_entry_is_ignored() {
        // Attacker sent "1.1.1.1"; our nginx appended the real peer 9.9.9.9.
        assert_eq!(
            client_ip_with_hops(&h("1.1.1.1, 9.9.9.9"), true, 1),
            "9.9.9.9"
        );
    }

    #[test]
    fn two_hops_picks_client_seen_by_edge_proxy() {
        // spoof, real client (added by edge), edge proxy (added by web nginx)
        assert_eq!(
            client_ip_with_hops(&h("1.1.1.1, 203.0.113.7, 10.0.0.2"), true, 2),
            "203.0.113.7"
        );
    }

    #[test]
    fn untrusted_returns_unknown_and_real_ip_fallback() {
        assert_eq!(client_ip_with_hops(&h("1.1.1.1"), false, 1), "unknown");
        let mut m = HeaderMap::new();
        m.insert("x-real-ip", HeaderValue::from_static("198.51.100.4"));
        assert_eq!(client_ip_with_hops(&m, true, 1), "198.51.100.4");
    }
}
