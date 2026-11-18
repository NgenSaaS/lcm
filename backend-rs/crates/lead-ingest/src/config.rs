//! Service configuration from environment variables.

use anyhow::{bail, Result};

#[derive(Debug, Clone)]
pub struct Config {
    pub environment: String,
    pub port: u16,
    /// Runtime DSN (may go through PgBouncer; all SQL is schema-qualified).
    pub database_url: String,
    /// Direct DSN for migrations (never PgBouncer). Defaults to `database_url`.
    pub database_direct_url: String,
    pub crm_base_url: String,
    pub internal_api_secret: String,
    pub webhook_token: String,
    pub webhook_ip_allowlist: Vec<String>,
    pub trusted_proxy_hops: usize,
    pub admin_token: String,
    pub llm_provider: String,
    pub anthropic_api_key: String,
    pub anthropic_model: String,
    pub openai_api_key: String,
    pub openai_model: String,
    pub openai_base_url: String,
    pub llm_timeout_secs: u64,
    pub llm_fallback: Option<String>,
    pub worker_concurrency: usize,
    pub job_lease_secs: i64,
    pub max_attempts: i32,
    pub clamav_addr: Option<String>,
    pub max_body_chars: usize,
}

fn env(key: &str) -> Option<String> {
    std::env::var(key)
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

fn env_or(key: &str, default: &str) -> String {
    env(key).unwrap_or_else(|| default.to_string())
}

fn env_num<T: std::str::FromStr>(key: &str, default: T) -> T {
    env(key).and_then(|v| v.parse().ok()).unwrap_or(default)
}

/// Database URLs. The migration (direct) URL always belongs to the same configuration family as
/// the pooled URL: a generic `DATABASE_DIRECT_URL` is never combined with a service-specific
/// `LEAD_INGEST_DATABASE_URL`, because the two may name different databases.
fn resolve_db_urls(get: impl Fn(&str) -> Option<String>) -> (String, String) {
    if let Some(url) = get("LEAD_INGEST_DATABASE_URL") {
        let direct = get("LEAD_INGEST_DATABASE_DIRECT_URL").unwrap_or_else(|| url.clone());
        return (url, direct);
    }
    let url = get("DATABASE_URL")
        .unwrap_or_else(|| "postgres://logistics:logistics@127.0.0.1:5432/logistics".into());
    let direct = get("LEAD_INGEST_DATABASE_DIRECT_URL")
        .or_else(|| get("DATABASE_DIRECT_URL"))
        .unwrap_or_else(|| url.clone());
    (url, direct)
}

impl Config {
    pub fn from_env() -> Result<Self> {
        let environment = env_or("ENVIRONMENT", "development");
        let (database_url, database_direct_url) = resolve_db_urls(env);
        let cfg = Self {
            port: env_num("PORT", 8090),
            database_direct_url,
            database_url,
            crm_base_url: env_or("CRM_INTERNAL_URL", "http://api:8080")
                .trim_end_matches('/')
                .to_string(),
            internal_api_secret: env_or("INTERNAL_API_SECRET", ""),
            webhook_token: env_or("LEAD_INGEST_WEBHOOK_TOKEN", ""),
            webhook_ip_allowlist: env_or("LEAD_INGEST_WEBHOOK_IP_ALLOWLIST", "")
                .split(',')
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect(),
            trusted_proxy_hops: env_num("TRUSTED_PROXY_HOPS", 1),
            admin_token: env_or("LEAD_INGEST_ADMIN_TOKEN", ""),
            llm_provider: env_or("LLM_PROVIDER", "claude").to_lowercase(),
            anthropic_api_key: env_or("ANTHROPIC_API_KEY", ""),
            anthropic_model: env_or("ANTHROPIC_MODEL", "claude-haiku-5-5"),
            openai_api_key: env_or("OPENAI_API_KEY", ""),
            openai_model: env_or("OPENAI_MODEL", "gpt-4o-mini"),
            openai_base_url: env_or("OPENAI_BASE_URL", "https://api.openai.com/v1")
                .trim_end_matches('/')
                .to_string(),
            llm_timeout_secs: env_num("LLM_TIMEOUT_SECS", 30),
            llm_fallback: env("LLM_FALLBACK_PROVIDER").map(|s| s.to_lowercase()),
            worker_concurrency: env_num("LEAD_INGEST_WORKERS", 4usize).clamp(1, 64),
            job_lease_secs: env_num("LEAD_INGEST_JOB_LEASE_SECS", 120i64).max(30),
            max_attempts: env_num("LEAD_INGEST_MAX_ATTEMPTS", 6i32).clamp(1, 20),
            clamav_addr: env("CLAMAV_ADDR"),
            max_body_chars: env_num("LEAD_INGEST_MAX_BODY_CHARS", 20_000usize),
            environment,
        };
        cfg.validate()?;
        Ok(cfg)
    }

    pub fn is_production(&self) -> bool {
        self.environment == "production"
    }

    fn validate(&self) -> Result<()> {
        if !self.is_production() {
            return Ok(());
        }
        if self.internal_api_secret.len() < 32 {
            bail!("INTERNAL_API_SECRET (>= 32 chars) is required in production");
        }
        if self.webhook_token.len() < 24 {
            bail!("LEAD_INGEST_WEBHOOK_TOKEN (>= 24 chars) is required in production");
        }
        if self.admin_token.len() < 24 {
            bail!("LEAD_INGEST_ADMIN_TOKEN (>= 24 chars) is required in production");
        }
        match self.llm_provider.as_str() {
            "claude" if self.anthropic_api_key.is_empty() => {
                bail!("ANTHROPIC_API_KEY required for LLM_PROVIDER=claude")
            }
            "openai" if self.openai_api_key.is_empty() => {
                bail!("OPENAI_API_KEY required for LLM_PROVIDER=openai")
            }
            "fake" => bail!("LLM_PROVIDER=fake is not allowed in production"),
            "claude" | "openai" => Ok(()),
            other => bail!("unknown LLM_PROVIDER {other}"),
        }
    }

    /// Defaults suitable for tests.
    pub fn for_tests(database_url: &str, crm_base_url: &str) -> Self {
        Self {
            environment: "test".into(),
            port: 0,
            database_url: database_url.into(),
            database_direct_url: database_url.into(),
            crm_base_url: crm_base_url.into(),
            internal_api_secret: "test-internal-api-secret-0123456789abcdef".into(),
            webhook_token: "test-webhook-token-0123456789".into(),
            webhook_ip_allowlist: vec![],
            trusted_proxy_hops: 1,
            admin_token: "test-admin-token-0123456789ab".into(),
            llm_provider: "fake".into(),
            anthropic_api_key: String::new(),
            anthropic_model: "claude-haiku-5-5".into(),
            openai_api_key: String::new(),
            openai_model: "gpt-4o-mini".into(),
            openai_base_url: "https://api.openai.com/v1".into(),
            llm_timeout_secs: 5,
            llm_fallback: None,
            worker_concurrency: 1,
            job_lease_secs: 60,
            max_attempts: 3,
            clamav_addr: None,
            max_body_chars: 20_000,
        }
    }
}

#[cfg(test)]
mod db_url_tests {
    use super::resolve_db_urls;
    use std::collections::HashMap;

    fn run(pairs: &[(&str, &str)]) -> (String, String) {
        let m: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        resolve_db_urls(|k| m.get(k).cloned())
    }

    #[test]
    fn service_url_never_mixes_with_generic_direct_url() {
        let (u, d) = run(&[
            ("LEAD_INGEST_DATABASE_URL", "pg://bouncer/li"),
            ("DATABASE_DIRECT_URL", "pg://other/crm"),
        ]);
        assert_eq!(
            (u.as_str(), d.as_str()),
            ("pg://bouncer/li", "pg://bouncer/li")
        );
        let (_, d) = run(&[
            ("LEAD_INGEST_DATABASE_URL", "pg://bouncer/li"),
            ("LEAD_INGEST_DATABASE_DIRECT_URL", "pg://pg/li"),
        ]);
        assert_eq!(d, "pg://pg/li");
    }

    #[test]
    fn generic_urls_pair_together() {
        let (u, d) = run(&[
            ("DATABASE_URL", "pg://bouncer/x"),
            ("DATABASE_DIRECT_URL", "pg://pg/x"),
        ]);
        assert_eq!((u.as_str(), d.as_str()), ("pg://bouncer/x", "pg://pg/x"));
    }
}
