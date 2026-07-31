//! Thin demo tenant seed for alpha / bravo / charlie (Rust replacement for one-shot Python job).
//!
//!   DATABASE_URL=postgres://... cargo run -p lcm-seed
//!   DEMO_TENANT_ADMIN_PASSWORD='Demo#Verify2026!' cargo run -p lcm-seed

use anyhow::Result;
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

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::new("info"))
        .with(tracing_subscriber::fmt::layer())
        .init();

    let admin_pw = std::env::var("DEMO_TENANT_ADMIN_PASSWORD")
        .unwrap_or_else(|_| "Demo#Verify2026!".into());
    let staff_pw = std::env::var("DEMO_STAFF_PASSWORD").unwrap_or_else(|_| "demo".into());
    let admin_hash = hash_password(&admin_pw)?;
    let staff_hash = hash_password(&staff_pw)?;

    let cfg = DbConfig::from_env();
    // Prefer direct URL for seed writes
    let pool = if cfg.database_direct_url.is_some() {
        lcm_db::connect_direct_pool(&cfg).await?
    } else {
        lcm_db::connect_pool(&cfg).await?
    };

    println!(
        "{:<10} {:<16} {:<28} {:<20} {}",
        "slug", "tenant_id", "admin_email", "password", "status"
    );
    println!("{}", "-".repeat(90));

    for t in TENANTS {
        let existing: Option<(String,)> =
            sqlx::query_as("SELECT id FROM tenants WHERE lower(slug) = lower($1)")
                .bind(t.slug)
                .fetch_optional(&pool)
                .await?;
        let force = std::env::var("DEMO_SEED_FORCE").ok().as_deref() == Some("1")
            || std::env::args().any(|a| a == "--force");

        let tenant_id = if let Some((id,)) = existing {
            if !force {
                println!(
                    "{:<10} {:<16} admin@{}.demo  {:<20} skipped",
                    t.slug, id, t.slug, admin_pw
                );
                continue;
            }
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

        // Ensure modules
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

        for (role, local) in [
            ("sales", "sales"),
            ("pricing", "pricing"),
            ("boss", "boss"),
        ] {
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

        // Tiny CRM sample: one client + enquiry/quote/invoice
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

        println!(
            "{:<10} {:<16} {:<28} {:<20} seeded",
            t.slug, tenant_id, admin_email, admin_pw
        );
    }

    println!("\nStaff password: {staff_pw}");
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
               is_super_user = $5, must_change_password = false WHERE id = $1"#,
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
