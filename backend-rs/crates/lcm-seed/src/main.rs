//! Idempotent bootstrap seed: platform admin + alpha / bravo / charlie demo tenants.
//!
//!   DATABASE_URL=postgres://... \
//!   PLATFORM_ADMIN_PASSWORD='…' \
//!   DEMO_TENANT_ADMIN_PASSWORD='…' \
//!   cargo run -p lcm-seed
//!
//! Deploy: fail if PLATFORM_ADMIN_PASSWORD is unset. Upsert passwords on every run.
//! DEMO_SEED_FORCE=1 / --force: wipe and recreate demo CRM rows (clients, enquiries, quotes, invoices).

mod crm;

use anyhow::{bail, Result};
use lcm_auth::hash_password;
use lcm_db::DbConfig;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};
use uuid::Uuid;

struct Spec {
    slug: &'static str,
    name: &'static str,
}

const TENANTS: &[Spec] = &[
    Spec {
        slug: "alpha",
        name: "Alpha Freight Demo",
    },
    Spec {
        slug: "bravo",
        name: "Bravo Logistics Demo",
    },
    Spec {
        slug: "charlie",
        name: "Charlie Shipping Demo",
    },
];

const PLATFORM_ADMIN_ID: &str = "u_platform_admin";

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::new("info"))
        .with(tracing_subscriber::fmt::layer())
        .init();

    let platform_email =
        std::env::var("PLATFORM_ADMIN_EMAIL").unwrap_or_else(|_| "reachpraburaj@gmail.com".into());
    let platform_pw = match std::env::var("PLATFORM_ADMIN_PASSWORD") {
        Ok(p) if !p.trim().is_empty() => p,
        _ => bail!(
            "PLATFORM_ADMIN_PASSWORD is required (set a GitHub Environment secret for deploy)"
        ),
    };
    // Security finding C3: no committed default passwords. Local dev compose opts in to the
    // historical weak demo credentials via DEMO_SEED_ALLOW_WEAK_PASSWORDS=true; every other
    // environment must supply strong secrets or the seed refuses to run.
    let allow_weak = matches!(
        std::env::var("DEMO_SEED_ALLOW_WEAK_PASSWORDS").as_deref(),
        Ok("1") | Ok("true") | Ok("TRUE") | Ok("yes")
    );
    let admin_pw = seed_password("DEMO_TENANT_ADMIN_PASSWORD", "Demo#Verify2026!", allow_weak)?;
    let staff_pw = seed_password("DEMO_STAFF_PASSWORD", "demo", allow_weak)?;
    let portal_pw = seed_password("DEMO_PORTAL_PASSWORD", "Demo#Portal2026!", allow_weak)?;
    if !allow_weak {
        check_strong("PLATFORM_ADMIN_PASSWORD", &platform_pw)?;
    }
    let root_domain = std::env::var("ROOT_DOMAIN").unwrap_or_default();
    let public_scheme = std::env::var("PUBLIC_URL_SCHEME").unwrap_or_else(|_| "https".into());
    let force = std::env::args().any(|a| a == "--force")
        || matches!(
            std::env::var("DEMO_SEED_FORCE").as_deref(),
            Ok("1") | Ok("true") | Ok("TRUE") | Ok("yes")
        );

    let platform_hash = hash_password(&platform_pw)?;
    let admin_hash = hash_password(&admin_pw)?;
    let staff_hash = hash_password(&staff_pw)?;
    let portal_hash = hash_password(&portal_pw)?;

    let cfg = DbConfig::from_env();
    let pool = if cfg.database_direct_url.is_some() {
        lcm_db::connect_direct_pool(&cfg).await?
    } else {
        lcm_db::connect_pool(&cfg).await?
    };

    // Legacy FK safety only — apex is platform mode, not this CRM workspace.
    let _ = sqlx::query(
        r#"INSERT INTO tenants (id, slug, name, created_at)
           VALUES ('t_default', 'default', 'Default (legacy)', NOW())
           ON CONFLICT (id) DO NOTHING"#,
    )
    .execute(&pool)
    .await;

    upsert_platform_admin(&pool, &platform_email, &platform_hash).await?;

    println!(
        "{:<10} {:<16} {:<36} {:<20} status",
        "slug", "tenant_id", "admin_email", "password"
    );
    println!("{}", "-".repeat(100));

    let mut seeded: Vec<(String, String, String)> = Vec::new();

    for t in TENANTS {
        let existing: Option<(String,)> =
            sqlx::query_as("SELECT id FROM tenants WHERE lower(slug) = lower($1)")
                .bind(t.slug)
                .fetch_optional(&pool)
                .await?;

        let tenant_id = if let Some((id,)) = existing {
            id
        } else {
            let id = format!("t_{}", &Uuid::new_v4().simple().to_string()[..12]);
            sqlx::query(
                "INSERT INTO tenants (id, slug, name, created_at) VALUES ($1, $2, $3, NOW())",
            )
            .bind(&id)
            .bind(t.slug)
            .bind(t.name)
            .execute(&pool)
            .await?;
            id
        };

        sqlx::query("UPDATE tenants SET plan = COALESCE(NULLIF(plan, ''), 'growth') WHERE id = $1")
            .bind(&tenant_id)
            .execute(&pool)
            .await?;

        for code in ["client_portal", "bulk_import", "accounting_sync"] {
            let _ = sqlx::query(
                r#"INSERT INTO tenant_modules (tenant_id, module_code, enabled)
                   VALUES ($1, $2, true)
                   ON CONFLICT (tenant_id, module_code) DO UPDATE SET enabled = true"#,
            )
            .bind(&tenant_id)
            .bind(code)
            .execute(&pool)
            .await;
        }

        let admin_email = format!("admin@{}.demo", t.slug);
        upsert_user(
            &pool,
            &tenant_id,
            &admin_email,
            &format!("{} Admin", t.name),
            "admin",
            &admin_hash,
            true,
        )
        .await?;

        let mut sales_id: Option<String> = None;
        let mut pricing_id: Option<String> = None;
        for (role, local) in [
            ("sales", "sales"),
            ("pricing", "pricing"),
            ("pricing", "pricing2"),
            ("boss", "boss"),
        ] {
            let email = format!("{local}@{}.demo", t.slug);
            let id = upsert_user(
                &pool,
                &tenant_id,
                &email,
                &format!("{} {local}", t.name),
                role,
                &staff_hash,
                false,
            )
            .await?;
            if local == "sales" {
                sales_id = Some(id);
            } else if local == "pricing" {
                pricing_id = Some(id);
            }
        }

        let client_id = crm::seed_crm_catalog(
            &pool,
            &tenant_id,
            t.slug,
            force,
            sales_id.as_deref(),
            pricing_id.as_deref(),
        )
        .await?;

        let portal_email = format!("portal@{}.demo", t.slug);
        let portal_existing: Option<(String,)> = sqlx::query_as(
            "SELECT id FROM users WHERE tenant_id = $1 AND lower(email) = lower($2)",
        )
        .bind(&tenant_id)
        .bind(&portal_email)
        .fetch_optional(&pool)
        .await?;
        if let Some((id,)) = portal_existing {
            sqlx::query(
                r#"UPDATE users SET name = $2, role = 'client_portal', client_id = $3,
                   hashed_password = $4, must_change_password = false, password_changed_at = NOW()
                   WHERE id = $1"#,
            )
            .bind(&id)
            .bind(format!("{} Portal", t.name))
            .bind(&client_id)
            .bind(&portal_hash)
            .execute(&pool)
            .await?;
        } else {
            let id = format!("u_portal_{}", t.slug);
            sqlx::query(
                r#"INSERT INTO users
                   (id, tenant_id, email, name, role, client_id, hashed_password,
                    is_super_user, is_platform_admin, must_change_password, password_changed_at, created_at)
                   VALUES ($1,$2,$3,$4,'client_portal',$5,$6,false,false,false,NOW(),NOW())
                   ON CONFLICT (id) DO UPDATE SET
                     email = EXCLUDED.email,
                     client_id = EXCLUDED.client_id,
                     hashed_password = EXCLUDED.hashed_password,
                     must_change_password = false,
                     password_changed_at = NOW()"#,
            )
            .bind(&id)
            .bind(&tenant_id)
            .bind(&portal_email)
            .bind(format!("{} Portal", t.name))
            .bind(&client_id)
            .bind(&portal_hash)
            .execute(&pool)
            .await?;
        }

        println!(
            "{:<10} {:<16} {:<36} {:<20} upserted",
            t.slug, tenant_id, admin_email, "(secret)"
        );
        println!(
            "{:<10} {:<16} {:<36} {:<20} portal",
            t.slug, tenant_id, portal_email, "(secret)"
        );
        seeded.push((t.slug.to_string(), tenant_id, admin_email));
    }

    // Machine-readable block for deploy scripts. Passwords are deliberately NOT printed
    // (security finding C3): they come from deployment secrets the operator already holds, and
    // stdout ends up in CI logs. Only URLs and login emails are emitted.
    println!("\n---BOOTSTRAP_CREDENTIALS_BEGIN---");
    let apex = if root_domain.is_empty() {
        "(set ROOT_DOMAIN)".to_string()
    } else {
        format!("{public_scheme}://{root_domain}")
    };
    println!("platform_url={apex}/login");
    println!("platform_email={platform_email}");
    for (slug, _tid, email) in &seeded {
        let tenant_url = if root_domain.is_empty() {
            format!("(set ROOT_DOMAIN)/login  # tenant={slug}")
        } else {
            format!("{public_scheme}://{slug}.{root_domain}/login")
        };
        println!("tenant_{slug}_url={tenant_url}");
        println!("tenant_{slug}_admin_email={email}");
        println!("tenant_{slug}_portal_email=portal@{slug}.demo");
    }
    println!("passwords=(from deployment secrets: PLATFORM_ADMIN_PASSWORD, DEMO_TENANT_ADMIN_PASSWORD, DEMO_PORTAL_PASSWORD, DEMO_STAFF_PASSWORD)");
    println!("---BOOTSTRAP_CREDENTIALS_END---");

    println!("\nBootstrap seed complete (idempotent upsert).");
    Ok(())
}

async fn upsert_platform_admin(pool: &sqlx::PgPool, email: &str, hash: &str) -> Result<()> {
    let by_id: Option<(String,)> = sqlx::query_as("SELECT id FROM users WHERE id = $1")
        .bind(PLATFORM_ADMIN_ID)
        .fetch_optional(pool)
        .await?;
    let by_email: Option<(String,)> = sqlx::query_as(
        r#"SELECT id FROM users
           WHERE COALESCE(is_platform_admin, false) = true AND lower(email) = lower($1)
           LIMIT 1"#,
    )
    .bind(email)
    .fetch_optional(pool)
    .await?;

    if let Some((id,)) = by_id.or(by_email) {
        sqlx::query(
            r#"UPDATE users SET email = $2, name = 'Platform Admin', role = 'admin',
               hashed_password = $3, tenant_id = NULL, is_platform_admin = true,
               is_super_user = true, must_change_password = false, password_changed_at = NOW()
               WHERE id = $1"#,
        )
        .bind(&id)
        .bind(email)
        .bind(hash)
        .execute(pool)
        .await?;
        println!("platform   (null)           {email:<36} (secret)             upserted");
    } else {
        sqlx::query(
            r#"INSERT INTO users
               (id, tenant_id, email, name, role, hashed_password,
                is_super_user, is_platform_admin, must_change_password, password_changed_at, created_at)
               VALUES ($1, NULL, $2, 'Platform Admin', 'admin', $3,
                       true, true, false, NOW(), NOW())"#,
        )
        .bind(PLATFORM_ADMIN_ID)
        .bind(email)
        .bind(hash)
        .execute(pool)
        .await?;
        println!("platform   (null)           {email:<36} (secret)             created");
    }
    Ok(())
}

async fn upsert_user(
    pool: &sqlx::PgPool,
    tenant_id: &str,
    email: &str,
    name: &str,
    role: &str,
    hash: &str,
    is_super: bool,
) -> Result<String> {
    let existing: Option<(String,)> =
        sqlx::query_as("SELECT id FROM users WHERE tenant_id = $1 AND lower(email) = lower($2)")
            .bind(tenant_id)
            .bind(email)
            .fetch_optional(pool)
            .await?;
    if let Some((id,)) = existing {
        sqlx::query(
            r#"UPDATE users SET name = $2, role = $3, hashed_password = $4,
               is_super_user = $5, must_change_password = false, password_changed_at = NOW()
               WHERE id = $1"#,
        )
        .bind(&id)
        .bind(name)
        .bind(role)
        .bind(hash)
        .bind(is_super)
        .execute(pool)
        .await?;
        Ok(id)
    } else {
        let id = format!("u_{}", &Uuid::new_v4().simple().to_string()[..12]);
        sqlx::query(
            r#"INSERT INTO users
               (id, tenant_id, email, name, role, hashed_password, is_super_user, is_platform_admin, must_change_password, created_at)
               VALUES ($1,$2,$3,$4,$5,$6,$7,false,false,NOW())"#,
        )
        .bind(&id)
        .bind(tenant_id)
        .bind(email)
        .bind(name)
        .bind(role)
        .bind(hash)
        .bind(is_super)
        .execute(pool)
        .await?;
        Ok(id)
    }
}

/// Read a seed password from `var`. Falls back to `weak_default` only when weak passwords are
/// explicitly allowed (local dev); otherwise the variable is required and must pass the
/// platform password policy.
fn seed_password(var: &str, weak_default: &str, allow_weak: bool) -> Result<String> {
    let value = std::env::var(var)
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty());
    match (value, allow_weak) {
        (Some(v), true) => Ok(v),
        (None, true) => Ok(weak_default.to_string()),
        (Some(v), false) => {
            check_strong(var, &v)?;
            Ok(v)
        }
        (None, false) => bail!(
            "{var} is required (set it as a deployment secret). For local dev only, set \
             DEMO_SEED_ALLOW_WEAK_PASSWORDS=true to use the built-in demo passwords."
        ),
    }
}

/// Known historical defaults that must never be accepted outside local dev.
const KNOWN_WEAK: &[&str] = &["demo", "Demo#Verify2026!", "Demo#Portal2026!", "password"];

fn check_strong(var: &str, value: &str) -> Result<()> {
    if KNOWN_WEAK.iter().any(|w| w.eq_ignore_ascii_case(value)) {
        bail!("{var} uses a published default password; choose a unique secret");
    }
    if let Err(errors) = lcm_auth::password_policy_ok(value) {
        bail!(
            "{var} does not meet the password policy: {}",
            errors.join("; ")
        );
    }
    Ok(())
}

#[cfg(test)]
mod seed_password_tests {
    use super::*;

    #[test]
    fn weak_defaults_rejected_without_opt_in() {
        assert!(check_strong("X", "demo").is_err());
        assert!(check_strong("X", "Demo#Portal2026!").is_err());
        assert!(check_strong("X", "short1!A").is_err());
        assert!(check_strong("X", "Unique#Secret-2026x").is_ok());
    }

    #[test]
    fn missing_secret_is_an_error_unless_weak_allowed() {
        let var = "LCM_SEED_TEST_UNSET_VAR";
        std::env::remove_var(var);
        assert!(seed_password(var, "demo", false).is_err());
        assert_eq!(seed_password(var, "demo", true).unwrap(), "demo");
    }
}
