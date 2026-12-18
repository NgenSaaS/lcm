use lcm_auth::AuthConfig;
use lcm_db::{connect_pool, DbConfig};
use lcm_kafka::{bus_from_env, Bus};
use redis::aio::ConnectionManager;
use sqlx::PgPool;

#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub auth: AuthConfig,
    pub redis: Option<ConnectionManager>,
    pub kafka: Bus,
    pub app_version: String,
    pub git_sha: String,
    pub environment: String,
    #[allow(dead_code)]
    pub list_cache_ttl_secs: u64,
}

impl AppState {
    pub async fn from_env(cfg: DbConfig) -> anyhow::Result<Self> {
        let db = connect_pool(&cfg).await?;
        let auth = AuthConfig::from_env();
        let redis = match std::env::var("REDIS_URL") {
            Ok(url) if !url.is_empty() => {
                let client = redis::Client::open(url)?;
                Some(ConnectionManager::new(client).await?)
            }
            _ => None,
        };
        let environment = std::env::var("ENVIRONMENT").unwrap_or_else(|_| "development".into());
        if environment == "production" && redis.is_none() {
            anyhow::bail!("REDIS_URL required in production");
        }
        Ok(Self {
            db,
            auth,
            redis,
            kafka: bus_from_env().await?,
            app_version: std::env::var("APP_VERSION").unwrap_or_else(|_| "0.1.0".into()),
            git_sha: std::env::var("GIT_SHA").unwrap_or_default(),
            environment,
            list_cache_ttl_secs: std::env::var("LIST_PAGE_CACHE_TTL_SECONDS")
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(90),
        })
    }

    #[cfg(test)]
    pub fn for_tests(db: PgPool) -> Self {
        use lcm_kafka::LocalBus;
        use std::sync::Arc;
        Self {
            db,
            auth: AuthConfig::from_env(),
            redis: None,
            kafka: Bus::Local(Arc::new(LocalBus::new(16))),
            app_version: "test".into(),
            git_sha: "test".into(),
            environment: "development".into(),
            list_cache_ttl_secs: 1,
        }
    }
}
