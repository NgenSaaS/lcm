//! Webhook authentication: shared tokens + optional IP allowlist.

use sha2::{Digest, Sha256};
use std::collections::HashSet;

#[derive(Debug, Clone)]
pub struct InboundAuthConfig {
    /// Shared bearer / query token. Empty = auth disabled (non-production only).
    pub shared_token: String,
    /// Optional exact IPs (comma-separated in env). Empty = no IP filter.
    pub ip_allowlist: HashSet<String>,
    pub environment: String,
}

impl InboundAuthConfig {
    pub fn from_env() -> Self {
        let token = std::env::var("INBOUND_WEBHOOK_TOKEN")
            .or_else(|_| std::env::var("BREVO_INBOUND_WEBHOOK_TOKEN"))
            .unwrap_or_default();
        let allow = std::env::var("INBOUND_WEBHOOK_IP_ALLOWLIST").unwrap_or_default();
        let ip_allowlist = allow
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .collect();
        Self {
            shared_token: token,
            ip_allowlist,
            environment: std::env::var("ENVIRONMENT").unwrap_or_else(|_| "development".into()),
        }
    }

    pub fn production_requires_token(&self) -> bool {
        self.environment == "production"
    }
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut d = 0u8;
    for (x, y) in a.bytes().zip(b.bytes()) {
        d |= x ^ y;
    }
    d == 0
}

/// Verify shared token (and optional IP allowlist).
///
/// `presented_token` may come from Authorization Bearer, `X-Inbound-Token`,
/// `X-Webhook-Token`, or `?token=` query.
pub fn verify_inbound_request(
    cfg: &InboundAuthConfig,
    client_ip: &str,
    presented_token: Option<&str>,
) -> Result<(), String> {
    if !cfg.ip_allowlist.is_empty() {
        let ip = client_ip.trim();
        let allowed = cfg.ip_allowlist.iter().any(|entry| {
            ip == entry.as_str()
                || (entry.ends_with('*') && ip.starts_with(entry.trim_end_matches('*')))
        });
        if !allowed {
            return Err("client IP not allowlisted".into());
        }
    }

    if cfg.shared_token.is_empty() {
        if cfg.production_requires_token() {
            return Err("INBOUND_WEBHOOK_TOKEN is required in production".into());
        }
        return Ok(());
    }

    let presented = presented_token
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "missing inbound webhook token".to_string())?;

    if constant_time_eq(presented, &cfg.shared_token) {
        return Ok(());
    }
    let mut hasher = Sha256::new();
    hasher.update(cfg.shared_token.as_bytes());
    let digest = hex::encode(hasher.finalize());
    if constant_time_eq(presented, &digest) {
        return Ok(());
    }
    Err("invalid inbound webhook token".into())
}

/// Pull token from common webhook header names / Authorization / query.
pub fn extract_presented_token(
    authorization: Option<&str>,
    inbound_token: Option<&str>,
    webhook_token: Option<&str>,
    query_token: Option<&str>,
) -> Option<String> {
    if let Some(auth) = authorization {
        if let Some(rest) = auth
            .strip_prefix("Bearer ")
            .or_else(|| auth.strip_prefix("bearer "))
        {
            let t = rest.trim();
            if !t.is_empty() {
                return Some(t.to_string());
            }
        }
    }
    for opt in [inbound_token, webhook_token, query_token] {
        if let Some(v) = opt.map(str::trim).filter(|s| !s.is_empty()) {
            return Some(v.to_string());
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_shared_token() {
        let cfg = InboundAuthConfig {
            shared_token: "secret".into(),
            ip_allowlist: HashSet::new(),
            environment: "development".into(),
        };
        assert!(verify_inbound_request(&cfg, "1.2.3.4", Some("secret")).is_ok());
        assert!(verify_inbound_request(&cfg, "1.2.3.4", Some("wrong")).is_err());
    }

    #[test]
    fn enforces_ip_allowlist() {
        let mut ips = HashSet::new();
        ips.insert("10.0.0.1".into());
        let cfg = InboundAuthConfig {
            shared_token: String::new(),
            ip_allowlist: ips,
            environment: "development".into(),
        };
        assert!(verify_inbound_request(&cfg, "10.0.0.1", None).is_ok());
        assert!(verify_inbound_request(&cfg, "10.0.0.2", None).is_err());
    }
}
