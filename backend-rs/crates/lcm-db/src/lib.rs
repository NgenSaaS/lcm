//! Postgres pool helpers — PgBouncer-aware URLs + RLS session GUC.

use anyhow::{Context, Result};
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use sqlx::{PgPool, Postgres, Transaction};
use std::str::FromStr;
use std::time::Duration;

#[derive(Clone, Debug)]
pub struct DbConfig {
    /// App traffic (typically via PgBouncer, transaction pooling).
    pub database_url: String,
    /// Migrations / DDL — direct Postgres, never through PgBouncer.
    pub database_direct_url: Option<String>,
    pub max_connections: u32,
}

impl DbConfig {
    pub fn from_env() -> Self {
        let database_url = std::env::var("DATABASE_URL")
            .unwrap_or_else(|_| "postgres://logistics:logistics@127.0.0.1:6432/logistics".into());
        let database_direct_url = std::env::var("DATABASE_DIRECT_URL").ok();
        let max_connections = std::env::var("DB_POOL_SIZE")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or(10);
        Self {
            database_url,
            database_direct_url,
            max_connections,
        }
    }
}

/// Normalize SQLAlchemy-style URLs (`postgresql+psycopg://`) to sqlx (`postgres://`).
pub fn normalize_pg_url(url: &str) -> String {
    url.replace("postgresql+psycopg://", "postgres://")
        .replace("postgresql+asyncpg://", "postgres://")
        .replace("postgresql://", "postgres://")
}

pub async fn connect_pool(cfg: &DbConfig) -> Result<PgPool> {
    let url = normalize_pg_url(&cfg.database_url);
    let opts = PgConnectOptions::from_str(&url).context("parse DATABASE_URL")?;
    // PgBouncer transaction mode: avoid server-side prepared statement cache issues.
    let opts = opts.statement_cache_capacity(0);
    PgPoolOptions::new()
        .max_connections(cfg.max_connections)
        .acquire_timeout(Duration::from_secs(10))
        .connect_with(opts)
        .await
        .context("connect DATABASE_URL")
}

pub async fn connect_direct_pool(cfg: &DbConfig) -> Result<PgPool> {
    let url = cfg
        .database_direct_url
        .as_deref()
        .map(normalize_pg_url)
        .unwrap_or_else(|| normalize_pg_url(&cfg.database_url));
    let opts = PgConnectOptions::from_str(&url).context("parse DATABASE_DIRECT_URL")?;
    PgPoolOptions::new()
        .max_connections(2)
        .connect_with(opts)
        .await
        .context("connect DATABASE_DIRECT_URL")
}

/// Run sqlx migrations against the **direct** Postgres URL.
pub async fn migrate(cfg: &DbConfig) -> Result<()> {
    let pool = connect_direct_pool(cfg).await?;
    sqlx::migrate!("../../migrations")
        .run(&pool)
        .await
        .context("sqlx migrate")?;
    Ok(())
}

/// Apply Postgres RLS GUC for the current transaction (matches Python `apply_rls_session`).
pub async fn apply_rls_session(tx: &mut Transaction<'_, Postgres>, tenant_id: &str) -> Result<()> {
    // SET LOCAL cannot take bound parameters for the setting name; escape single quotes.
    let safe = tenant_id.replace('\'', "''");
    let sql = format!("SET LOCAL app.tenant_id = '{safe}'");
    sqlx::query(&sql).execute(&mut **tx).await?;
    Ok(())
}

pub async fn ping(pool: &PgPool) -> Result<()> {
    sqlx::query("SELECT 1").execute(pool).await?;
    Ok(())
}
