//! Tenant resolution from Host / X-Tenant-Slug (parity with FastAPI TenantMiddleware).

use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use axum::http::{HeaderMap, HeaderName, StatusCode};
use serde::{Deserialize, Serialize};

pub const DEFAULT_TENANT_ID: &str = "t_default";
pub const PLATFORM_SENTINEL: &str = "__platform__";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TenantContext {
    pub tenant_id: Option<String>,
    pub tenant_slug: Option<String>,
    pub platform_mode: bool,
}

impl Default for TenantContext {
    fn default() -> Self {
        Self {
            tenant_id: Some(DEFAULT_TENANT_ID.to_string()),
            tenant_slug: Some("default".to_string()),
            platform_mode: false,
        }
    }
}

fn host_from_headers(headers: &HeaderMap) -> String {
    headers
        .get(axum::http::header::HOST)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .split(':')
        .next()
        .unwrap_or("")
        .to_lowercase()
}

/// True when Host is the apex / www apex, or `platform.*` / `admin.*` (FastAPI parity).
/// Apex == ROOT_DOMAIN is the platform control plane for SaaS deploys.
pub fn is_platform_host(headers: &HeaderMap, root_domain: &str) -> bool {
    let host = host_from_headers(headers);
    if host.is_empty() {
        return false;
    }
    if host.starts_with("platform.") || host.starts_with("admin.") {
        return true;
    }
    let root = root_domain.trim_start_matches('.').to_lowercase();
    if root.is_empty() {
        return false;
    }
    host == root || host == format!("www.{root}")
}

/// Resolve slug from Host subdomain or `X-Tenant-Slug` (dev).
/// Returns `None` when the host is a platform host (caller should use platform mode).
pub fn resolve_slug_from_headers(headers: &HeaderMap, root_domain: &str) -> Option<String> {
    if let Some(slug) = headers
        .get("x-tenant-slug")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return Some(slug.to_lowercase());
    }
    let host = host_from_headers(headers);
    if root_domain.is_empty() || host.is_empty() {
        return None;
    }
    let root = root_domain.trim_start_matches('.').to_lowercase();
    // Apex / www → platform control plane (not the legacy "default" CRM tenant).
    if host == root || host == format!("www.{root}") {
        return None;
    }
    if host.starts_with("platform.") || host.starts_with("admin.") {
        return None;
    }
    if let Some(prefix) = host.strip_suffix(&format!(".{root}")) {
        let slug = prefix.split('.').next().unwrap_or("");
        if !slug.is_empty() && slug != "www" && slug != "platform" && slug != "admin" {
            return Some(slug.to_string());
        }
    }
    None
}

pub fn is_platform_path(path: &str) -> bool {
    path == "/api/platform" || path.starts_with("/api/platform/")
}

#[derive(Clone, Debug)]
pub struct TenantState {
    pub root_domain: String,
    pub default_slug: String,
}

impl TenantState {
    pub fn from_env() -> Self {
        Self {
            root_domain: std::env::var("ROOT_DOMAIN").unwrap_or_default(),
            default_slug: std::env::var("DEFAULT_TENANT_SLUG").unwrap_or_else(|_| "default".into()),
        }
    }
}

/// Extractor: slug only (ID lookup happens in handlers via DB).
#[derive(Debug, Clone)]
pub struct RequestTenant {
    pub slug: String,
    pub platform_mode: bool,
}

impl<S> FromRequestParts<S> for RequestTenant
where
    S: Send + Sync,
{
    type Rejection = (StatusCode, String);

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        let path = parts.uri.path();
        if is_platform_path(path) {
            return Ok(Self {
                slug: PLATFORM_SENTINEL.to_string(),
                platform_mode: true,
            });
        }
        let root = std::env::var("ROOT_DOMAIN").unwrap_or_default();
        if is_platform_host(&parts.headers, &root) {
            return Ok(Self {
                slug: PLATFORM_SENTINEL.to_string(),
                platform_mode: true,
            });
        }
        let default_slug =
            std::env::var("DEFAULT_TENANT_SLUG").unwrap_or_else(|_| "default".into());
        let slug = resolve_slug_from_headers(&parts.headers, &root).unwrap_or(default_slug);
        Ok(Self {
            slug,
            platform_mode: false,
        })
    }
}

pub fn skip_tenant_for_path(path: &str) -> bool {
    matches!(
        path,
        "/docs" | "/redoc" | "/openapi.json" | "/metrics" | "/api/health" | "/api/health/ready"
    ) || path.starts_with("/docs/")
        || path.starts_with("/redoc/")
}

pub static TENANT_ID_HEADER: HeaderName = HeaderName::from_static("x-lcm-tenant-id");

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    #[test]
    fn resolve_slug_header() {
        let mut h = HeaderMap::new();
        h.insert("x-tenant-slug", HeaderValue::from_static("Alpha"));
        assert_eq!(
            resolve_slug_from_headers(&h, "example.com").as_deref(),
            Some("alpha")
        );
    }

    #[test]
    fn resolve_slug_host() {
        let mut h = HeaderMap::new();
        h.insert(
            axum::http::header::HOST,
            HeaderValue::from_static("beta.exphosted.com"),
        );
        assert_eq!(
            resolve_slug_from_headers(&h, "exphosted.com").as_deref(),
            Some("beta")
        );
    }

    #[test]
    fn apex_is_platform_not_default_slug() {
        let mut h = HeaderMap::new();
        h.insert(
            axum::http::header::HOST,
            HeaderValue::from_static("saas.tsvhrms.online"),
        );
        assert!(is_platform_host(&h, "saas.tsvhrms.online"));
        assert_eq!(resolve_slug_from_headers(&h, "saas.tsvhrms.online"), None);
    }

    #[test]
    fn platform_prefix_host() {
        let mut h = HeaderMap::new();
        h.insert(
            axum::http::header::HOST,
            HeaderValue::from_static("platform.tsvhrms.online"),
        );
        assert!(is_platform_host(&h, "tsvhrms.online"));
        assert_eq!(resolve_slug_from_headers(&h, "tsvhrms.online"), None);
    }

    #[test]
    fn platform_paths() {
        assert!(is_platform_path("/api/platform"));
        assert!(is_platform_path("/api/platform/tenants"));
        assert!(!is_platform_path("/api/clients"));
    }
}
