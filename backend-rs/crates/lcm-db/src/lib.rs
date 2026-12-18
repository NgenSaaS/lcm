//! Postgres pool helpers — PgBouncer-aware URLs + RLS session GUC + migrate guards.

use anyhow::{bail, Context, Result};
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
    pub min_connections: u32,
    pub acquire_timeout_secs: u64,
    pub idle_timeout_secs: u64,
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
            min_connections: std::env::var("DB_POOL_MIN")
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(1),
            acquire_timeout_secs: std::env::var("DB_ACQUIRE_TIMEOUT_SECS")
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(10),
            idle_timeout_secs: std::env::var("DB_IDLE_TIMEOUT_SECS")
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(300),
        }
    }
}

/// Normalize SQLAlchemy-style URLs (`postgresql+psycopg://`) to sqlx (`postgres://`).
pub fn normalize_pg_url(url: &str) -> String {
    url.replace("postgresql+psycopg://", "postgres://")
        .replace("postgresql+asyncpg://", "postgres://")
        .replace("postgresql://", "postgres://")
}

pub fn looks_like_pgbouncer(url: &str) -> bool {
    let u = url.to_lowercase();
    u.contains("pgbouncer") || u.contains(":6432")
}

pub async fn connect_pool(cfg: &DbConfig) -> Result<PgPool> {
    let url = normalize_pg_url(&cfg.database_url);
    let opts = PgConnectOptions::from_str(&url).context("parse DATABASE_URL")?;
    // PgBouncer transaction pooling needs max_prepared_statements > 0 (compose sets 100)
    // so named prepares are remapped across backends. Disable client statement cache as
    // defense in depth when cache eviction / DEALLOCATE is imperfect under pooling.
    let opts = opts.statement_cache_capacity(0);
    if looks_like_pgbouncer(&url) {
        tracing::info!(
            "DATABASE_URL looks like PgBouncer; ensure max_prepared_statements > 0 \
             (edoburu: MAX_PREPARED_STATEMENTS) for sqlx under transaction pooling"
        );
    }
    PgPoolOptions::new()
        .max_connections(cfg.max_connections)
        .min_connections(cfg.min_connections)
        .acquire_timeout(Duration::from_secs(cfg.acquire_timeout_secs))
        .idle_timeout(Duration::from_secs(cfg.idle_timeout_secs))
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
    if looks_like_pgbouncer(&url) && cfg.database_direct_url.is_none() {
        bail!(
            "DATABASE_DIRECT_URL is required for migrations (refusing PgBouncer URL {})",
            url
        );
    }
    if cfg
        .database_direct_url
        .as_ref()
        .is_some_and(|d| looks_like_pgbouncer(d))
    {
        bail!("DATABASE_DIRECT_URL must point at Postgres directly, not PgBouncer");
    }
    let opts = PgConnectOptions::from_str(&url).context("parse DATABASE_DIRECT_URL")?;
    PgPoolOptions::new()
        .max_connections(2)
        .connect_with(opts)
        .await
        .context("connect DATABASE_DIRECT_URL")
}

/// Frozen Alembic-era schema (001→head). Applied only when `public.users` is missing.
pub const BASELINE_SQL: &str = include_str!("../../../schema/baseline_033.sql");

/// True when greenfield bootstrap is required (no `public.users` relation).
pub async fn baseline_needed(pool: &PgPool) -> Result<bool> {
    let missing: bool = sqlx::query_scalar("SELECT to_regclass('public.users') IS NULL")
        .fetch_one(pool)
        .await
        .context("check public.users")?;
    Ok(missing)
}

/// Apply [`BASELINE_SQL`] when the database has no `users` table; no-op otherwise.
pub async fn bootstrap(cfg: &DbConfig) -> Result<()> {
    let pool = connect_direct_pool(cfg).await?;
    if !baseline_needed(&pool).await? {
        tracing::info!("baseline skip: public.users already exists");
        return Ok(());
    }
    tracing::info!("applying schema/baseline_033.sql (greenfield)");
    sqlx::raw_sql(BASELINE_SQL)
        .execute(&pool)
        .await
        .context("apply baseline_033.sql")?;
    Ok(())
}

/// Run sqlx migrations against the **direct** Postgres URL only.
pub async fn migrate(cfg: &DbConfig) -> Result<()> {
    let pool = connect_direct_pool(cfg).await?;
    sqlx::migrate!("../../migrations")
        .run(&pool)
        .await
        .context("sqlx migrate")?;
    Ok(())
}

/// Greenfield-safe: bootstrap baseline if needed, then sqlx migrate.
pub async fn upgrade(cfg: &DbConfig) -> Result<()> {
    bootstrap(cfg).await?;
    migrate(cfg).await?;
    provision_app_login(cfg).await?;
    Ok(())
}

/// Security finding C1 follow-up: a dedicated, non-superuser login for application traffic.
///
/// When `DB_APP_PASSWORD` is set, the migration step (which runs as the database owner) creates
/// or updates the login `DB_APP_USER` (default `lcm_api`): NOSUPERUSER, NOCREATEDB,
/// NOCREATEROLE, NOREPLICATION, with DML on all tables and membership of `lcm_app` so tenant
/// transactions can `SET LOCAL ROLE lcm_app`. It keeps BYPASSRLS so platform and worker paths
/// that span workspaces still work outside tenant transactions; inside them, `lcm_app` (no
/// BYPASSRLS) applies the policies. What a superuser could do and this login cannot: DDL,
/// `COPY ... PROGRAM`, `ALTER SYSTEM`, creating roles or extensions, reading server files.
/// Point `DATABASE_URL` at this login; keep `DATABASE_DIRECT_URL` on the owner for migrations.
pub async fn provision_app_login(cfg: &DbConfig) -> Result<()> {
    let Some(password) = std::env::var("DB_APP_PASSWORD")
        .ok()
        .filter(|p| !p.is_empty())
    else {
        return Ok(());
    };
    let user = std::env::var("DB_APP_USER").unwrap_or_else(|_| "lcm_api".into());
    if user.is_empty()
        || user.len() > 63
        || !user
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
    {
        bail!("DB_APP_USER must be lower-case letters, digits or _");
    }
    if password.len() < 16 {
        bail!("DB_APP_PASSWORD must be at least 16 characters");
    }
    let pool = connect_direct_pool(cfg).await?;
    let exists: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $1)")
            .bind(&user)
            .fetch_one(&pool)
            .await?;
    let verb = if exists { "ALTER" } else { "CREATE" };
    // Identifier and literal are quoted by Postgres itself (format %I / %L).
    let stmt: String = sqlx::query_scalar(&format!(
        "SELECT format('{verb} ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS INHERIT', $1::text, $2::text)"
    ))
    .bind(&user)
    .bind(&password)
    .fetch_one(&pool)
    .await?;
    sqlx::query(&stmt)
        .execute(&pool)
        .await
        .context("create/alter app login")?;
    let grants = [
        "GRANT CONNECT ON DATABASE %s TO %I",
        "GRANT USAGE ON SCHEMA public TO %I",
        "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO %I",
        "GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO %I",
        "GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO %I",
        "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I",
        "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO %I",
        "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO %I",
        "GRANT lcm_app TO %I",
    ];
    for g in grants {
        let stmt: String = if g.contains("%s") {
            sqlx::query_scalar(&format!(
                "SELECT format('{g}', quote_ident(current_database()), $1::text)"
            ))
            .bind(&user)
            .fetch_one(&pool)
            .await?
        } else {
            sqlx::query_scalar(&format!("SELECT format('{g}', $1::text)"))
                .bind(&user)
                .fetch_one(&pool)
                .await?
        };
        sqlx::query(&stmt)
            .execute(&pool)
            .await
            .with_context(|| format!("grant for app login: {g}"))?;
    }
    // Same rights in the lead-ingest service schema when it exists (it may be migrated later;
    // default privileges cover tables created afterwards by the owner).
    let has_li: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'lead_ingest')",
    )
    .fetch_one(&pool)
    .await?;
    if has_li {
        for g in [
            "GRANT USAGE ON SCHEMA lead_ingest TO %I",
            "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA lead_ingest TO %I",
            "GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA lead_ingest TO %I",
            "ALTER DEFAULT PRIVILEGES IN SCHEMA lead_ingest GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I",
            "ALTER DEFAULT PRIVILEGES IN SCHEMA lead_ingest GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO %I",
        ] {
            let stmt: String = sqlx::query_scalar(&format!("SELECT format('{g}', $1::text)"))
                .bind(&user)
                .fetch_one(&pool)
                .await?;
            sqlx::query(&stmt).execute(&pool).await.with_context(|| format!("grant for app login: {g}"))?;
        }
    }
    tracing::info!(user = %user, "application database login provisioned");
    Ok(())
}

/// Role tenant transactions switch to (ADR-0002). Override with `DB_RLS_ROLE`; set it to an
/// empty string only for emergency rollback (RLS is then bypassed by a superuser connection).
pub fn rls_role() -> String {
    std::env::var("DB_RLS_ROLE").unwrap_or_else(|_| "lcm_app".into())
}

/// Make the current transaction tenant-scoped at the database level.
///
/// Runs `SET LOCAL ROLE lcm_app` (non-superuser, no BYPASSRLS) and sets `app.tenant_id` with
/// `set_config(..., is_local => true)`, so every statement in the transaction — including reads
/// through views — is filtered by the fail-closed `lcm_tenant_isolation` policies. Both settings
/// end with the transaction, which keeps this safe under PgBouncer transaction pooling.
pub async fn apply_rls_session(tx: &mut Transaction<'_, Postgres>, tenant_id: &str) -> Result<()> {
    if tenant_id.is_empty() {
        let env = std::env::var("ENVIRONMENT").unwrap_or_default();
        if env == "production" {
            bail!("empty tenant_id refused for RLS in production");
        }
        // Dev/test platform users without a tenant keep the connection role.
        return Ok(());
    }
    let role = rls_role();
    if !role.is_empty() {
        if !role.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            bail!("invalid DB_RLS_ROLE");
        }
        sqlx::query(&format!("SET LOCAL ROLE {role}"))
            .execute(&mut **tx)
            .await
            .context("SET LOCAL ROLE (has migration 20261116000001_rls_enforce run?)")?;
    }
    sqlx::query("SELECT set_config('app.tenant_id', $1, true)")
        .bind(tenant_id)
        .execute(&mut **tx)
        .await
        .context("set app.tenant_id")?;
    Ok(())
}

/// Begin a tenant-scoped transaction with RLS GUC applied.
pub async fn begin_tenant_tx<'a>(
    pool: &'a PgPool,
    tenant_id: &str,
) -> Result<Transaction<'a, Postgres>> {
    let mut tx = pool.begin().await?;
    apply_rls_session(&mut tx, tenant_id).await?;
    Ok(tx)
}

pub async fn ping(pool: &PgPool) -> Result<()> {
    sqlx::query("SELECT 1").execute(pool).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_url() {
        assert!(normalize_pg_url("postgresql+psycopg://u:p@h/db").starts_with("postgres://"));
    }

    #[test]
    fn pgbouncer_detect() {
        assert!(looks_like_pgbouncer("postgres://x@pgbouncer:5432/db"));
        assert!(looks_like_pgbouncer("postgres://x@127.0.0.1:6432/db"));
        assert!(!looks_like_pgbouncer("postgres://x@postgres:5432/db"));
    }
}
