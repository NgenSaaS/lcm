//! lcm-migrate — schema bootstrap + sqlx migrate (Alembic replacement).
//!
//! Usage:
//!   DATABASE_DIRECT_URL=postgres://... lcm-migrate upgrade
//!   lcm-migrate bootstrap
//!   lcm-migrate run
//!   lcm-migrate info

use anyhow::{bail, Result};
use lcm_db::{looks_like_pgbouncer, normalize_pg_url, DbConfig};

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    let args: Vec<String> = std::env::args().skip(1).collect();
    let cmd = args.first().map(String::as_str).unwrap_or("upgrade");

    let cfg = DbConfig::from_env();
    let direct = cfg
        .database_direct_url
        .clone()
        .unwrap_or_else(|| cfg.database_url.clone());
    let direct = normalize_pg_url(&direct);
    if looks_like_pgbouncer(&direct) {
        bail!("Refusing to migrate through PgBouncer. Set DATABASE_DIRECT_URL to Postgres.");
    }
    // Never print the password (logs end up in CI and container output).
    let direct = redact_password(&direct);

    match cmd {
        "upgrade" | "all" => {
            println!("Bootstrap + sqlx migrate via {direct}");
            lcm_db::upgrade(&cfg).await?;
            println!("Upgrade complete.");
        }
        "bootstrap" => {
            println!("Bootstrap baseline via {direct}");
            lcm_db::bootstrap(&cfg).await?;
            println!("Bootstrap complete.");
        }
        "run" | "up" => {
            println!("sqlx migrate via {direct}");
            lcm_db::migrate(&cfg).await?;
            println!("Migrations applied.");
        }
        "info" | "current" => {
            println!(
                "DATABASE_URL={}",
                redact_password(&normalize_pg_url(&cfg.database_url))
            );
            println!("DATABASE_DIRECT_URL={direct}");
            println!("Baseline: backend-rs/schema/baseline_033.sql (if public.users missing)");
            println!("Migrations dir: backend-rs/migrations (sqlx)");
        }
        "add" => {
            let name = args.get(1).map(String::as_str).unwrap_or("change");
            println!(
                "Create files manually:\n  migrations/YYYYMMDDHHMMSS_{name}.sql\n  migrations/YYYYMMDDHHMMSS_{name}.down.sql"
            );
            println!("Or: sqlx migrate add {name}");
        }
        other => bail!("unknown command: {other} (upgrade|bootstrap|run|info|add)"),
    }
    Ok(())
}

fn redact_password(url: &str) -> String {
    match (url.find("://"), url.rfind('@')) {
        (Some(s), Some(at)) if at > s + 3 => {
            let creds = &url[s + 3..at];
            match creds.find(':') {
                Some(c) => format!("{}{}:***{}", &url[..s + 3], &creds[..c], &url[at..]),
                None => url.to_string(),
            }
        }
        _ => url.to_string(),
    }
}

#[cfg(test)]
mod redact_tests {
    #[test]
    fn hides_password() {
        assert_eq!(
            super::redact_password("postgres://app:s3cr%40t@db:5432/x"),
            "postgres://app:***@db:5432/x"
        );
        assert_eq!(super::redact_password("postgres://db/x"), "postgres://db/x");
    }
}
