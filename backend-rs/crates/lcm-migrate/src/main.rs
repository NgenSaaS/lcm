//! lcm-migrate — sqlx migrate CLI (Alembic equivalent).
//!
//! Usage:
//!   DATABASE_DIRECT_URL=postgres://... lcm-migrate
//!   lcm-migrate info

use anyhow::{bail, Result};
use lcm_db::{looks_like_pgbouncer, normalize_pg_url, DbConfig};

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    let args: Vec<String> = std::env::args().skip(1).collect();
    let cmd = args.first().map(String::as_str).unwrap_or("run");

    let cfg = DbConfig::from_env();
    let direct = cfg
        .database_direct_url
        .clone()
        .unwrap_or_else(|| cfg.database_url.clone());
    let direct = normalize_pg_url(&direct);
    if looks_like_pgbouncer(&direct) {
        bail!("Refusing to migrate through PgBouncer. Set DATABASE_DIRECT_URL to Postgres.");
    }

    match cmd {
        "run" | "upgrade" | "up" => {
            println!("Migrating via {direct}");
            lcm_db::migrate(&cfg).await?;
            println!("Migrations applied.");
        }
        "info" | "current" => {
            println!("DATABASE_URL={}", normalize_pg_url(&cfg.database_url));
            println!("DATABASE_DIRECT_URL={direct}");
            println!("Migrations dir: backend-rs/migrations");
            println!("Note: baseline schema through Alembic 033; sqlx owns additive revisions.");
        }
        "add" => {
            let name = args.get(1).map(String::as_str).unwrap_or("change");
            println!(
                "Create files manually:\n  migrations/YYYYMMDDHHMMSS_{name}.sql\n  migrations/YYYYMMDDHHMMSS_{name}.down.sql"
            );
            println!("Or: sqlx migrate add {name}");
        }
        other => bail!("unknown command: {other} (run|info|add)"),
    }
    Ok(())
}
