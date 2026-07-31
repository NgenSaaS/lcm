use lcm_auth::AuthConfig;
use lcm_db::{connect_pool, DbConfig};
use lcm_kafka::{bus_from_env, LocalBus};
use redis::aio::ConnectionManager;
use sqlx::PgPool;
use std::sync::Arc;

#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub auth: AuthConfig,
    pub redis: Option<ConnectionManager>,
    pub kafka: Arc<LocalBus>,
    pub app_version: String,
    pub git_sha: String,
    pub environment: String,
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
        Ok(Self {
            db,
            auth,
            redis,
            kafka: bus_from_env(),
            app_version: std::env::var("APP_VERSION").unwrap_or_else(|_| "0.1.0".into()),
            git_sha: std::env::var("GIT_SHA").unwrap_or_default(),
            environment: std::env::var("ENVIRONMENT").unwrap_or_else(|_| "development".into()),
        })
    }
}
