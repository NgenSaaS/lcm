//! Idempotent bootstrap seed: platform admin + alpha / bravo / charlie demo tenants.
//!
//!   DATABASE_URL=postgres://... \
//!   PLATFORM_ADMIN_PASSWORD='…' \
//!   DEMO_TENANT_ADMIN_PASSWORD='…' \
//!   cargo run -p lcm-seed
//!
//! Deploy: fail if PLATFORM_ADMIN_PASSWORD is unset. Upsert passwords on every run.
//! DEMO_SEED_FORCE=1 / --force: still upserts; reserved for wiping/recreating demo CRM rows.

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

    let platform_email = std::env::var("PLATFORM_ADMIN_EMAIL")
        .unwrap_or_else(|_| "reachpraburaj@gmail.com".into());
    let platform_pw = match std::env::var("PLATFORM_ADMIN_PASSWORD") {
        Ok(p) if !p.trim().is_empty() => p,
        _ => bail!(
            "PLATFORM_ADMIN_PASSWORD is required (set a GitHub Environment secret for deploy)"
        ),
    };
    let admin_pw =
        std::env::var("DEMO_TENANT_ADMIN_PASSWORD").unwrap_or_else(|_| "Demo#Verify2026!".into());
    let staff_pw = std::env::var("DEMO_STAFF_PASSWORD").unwrap_or_else(|_| "demo".into());
    let portal_pw =
        std::env::var("DEMO_PORTAL_PASSWORD").unwrap_or_else(|_| "Demo#Portal2026!".into());
    let root_domain = std::env::var("ROOT_DOMAIN").unwrap_or_default();
    let public_scheme = std::env::var("PUBLIC_URL_SCHEME").unwrap_or_else(|_| "https".into());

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

        for (role, local) in [("sales", "sales"), ("pricing", "pricing"), ("boss", "boss")] {
            let email = format!("{local}@{}.demo", t.slug);
            upsert_user(
                &pool,
                &tenant_id,
                &email,
                &format!("{} {role}", t.name),
                role,
                &staff_hash,
                false,
            )
            .await?;
        }

        let client_id = format!("{}_sample_client", t.slug);
        let _ = sqlx::query(
            r#"INSERT INTO clients (id, tenant_id, client_name, company_name, email, phone, status, created_at)
               VALUES ($1, $2, $3, $4, $5, $6, 'Active', NOW())
               ON CONFLICT (id) DO UPDATE SET
                 client_name = EXCLUDED.client_name,
                 company_name = EXCLUDED.company_name,
                 email = EXCLUDED.email,
                 phone = EXCLUDED.phone"#,
        )
        .bind(&client_id)
        .bind(&tenant_id)
        .bind(format!("{} Sample Client", t.name))
        .bind(format!("{} Logistics LLC", t.name))
        .bind(format!("client@{}.demo", t.slug))
        .bind("+10000000000")
        .execute(&pool)
        .await;

        let enquiry_id = format!("{}_sample_enquiry", t.slug);
        let _ = sqlx::query(
            r#"INSERT INTO enquiries (id, tenant_id, client_id, enquiry_id, customer_company_name, contact_email, created_at)
               VALUES ($1, $2, $3, $4, $5, $6, NOW())
               ON CONFLICT (id) DO UPDATE SET client_id = EXCLUDED.client_id,
                 customer_company_name = EXCLUDED.customer_company_name"#,
        )
        .bind(&enquiry_id)
        .bind(&tenant_id)
        .bind(&client_id)
        .bind(format!("ENQ-{}", t.slug.to_uppercase()))
        .bind(format!("{} Logistics LLC", t.name))
        .bind(format!("client@{}.demo", t.slug))
        .execute(&pool)
        .await;

        let quote_id = format!("{}_sample_quote", t.slug);
        let _ = sqlx::query(
            r#"INSERT INTO quotations (id, tenant_id, client_id, enquiry_id, quote_id, final_amount, created_at)
               VALUES ($1, $2, $3, $4, $5, 12500.00, NOW())
               ON CONFLICT (id) DO UPDATE SET final_amount = EXCLUDED.final_amount"#,
        )
        .bind(&quote_id)
        .bind(&tenant_id)
        .bind(&client_id)
        .bind(&enquiry_id)
        .bind(format!("Q-{}", t.slug.to_uppercase()))
        .execute(&pool)
        .await;

        let invoice_id = format!("{}_sample_invoice", t.slug);
        let _ = sqlx::query(
            r#"INSERT INTO invoices (id, tenant_id, client_id, invoice_id, total_amount, paid_amount, due_amount, created_at)
               VALUES ($1, $2, $3, $4, 12500.00, 0, 12500.00, NOW())
               ON CONFLICT (id) DO UPDATE SET total_amount = EXCLUDED.total_amount,
                 due_amount = EXCLUDED.due_amount"#,
        )
        .bind(&invoice_id)
        .bind(&tenant_id)
        .bind(&client_id)
        .bind(format!("INV-{}", t.slug.to_uppercase()))
        .execute(&pool)
        .await;

        let _ = sqlx::query(
            r#"INSERT INTO shipments
               (id, tracking_public_id, client_id, invoice_id, status_code, tenant_id, location_label, created_at, updated_at)
               SELECT $1, $2, $3, $4, s.code, $5, 'Origin hub', NOW(), NOW()
               FROM lk_shipment_tracking_status s
               LIMIT 1
               ON CONFLICT (id) DO NOTHING"#,
        )
        .bind(format!("{}_sample_shipment", t.slug))
        .bind(format!("trk-{}-sample", t.slug))
        .bind(&client_id)
        .bind(&invoice_id)
        .bind(&tenant_id)
        .execute(&pool)
        .await;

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
            let _ = sqlx::query(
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
            .await;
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

    // Machine-readable block for deploy scripts (passwords included for VPS file only).
    println!("\n---BOOTSTRAP_CREDENTIALS_BEGIN---");
    let apex = if root_domain.is_empty() {
        "(set ROOT_DOMAIN)".to_string()
    } else {
        format!("{public_scheme}://{root_domain}")
    };
    println!("platform_url={apex}/login");
    println!("platform_email={platform_email}");
    println!("platform_password={platform_pw}");
    for (slug, _tid, email) in &seeded {
        let tenant_url = if root_domain.is_empty() {
            format!("(set ROOT_DOMAIN)/login  # tenant={slug}")
        } else {
            format!("{public_scheme}://{slug}.{root_domain}/login")
        };
        println!("tenant_{slug}_url={tenant_url}");
        println!("tenant_{slug}_admin_email={email}");
        println!("tenant_{slug}_admin_password={admin_pw}");
        println!("tenant_{slug}_portal_email=portal@{slug}.demo");
        println!("tenant_{slug}_portal_password={portal_pw}");
    }
    println!("staff_password={staff_pw}");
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
) -> Result<()> {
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
    }
    Ok(())
}
