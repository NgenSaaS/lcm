//! Tenant provisioner — platform create + demo-request approve (Python tenant_provision parity).

use anyhow::{bail, Result};
use chrono::{Duration, Utc};
use lcm_auth::hash_password;
use sqlx::{PgPool, Postgres, Transaction};
use uuid::Uuid;

const MODULES: &[&str] = &[
    "client_portal",
    "bulk_import",
    "accounting_sync",
    "compliance_toolkit",
];

pub struct ProvisionInput<'a> {
    pub slug: &'a str,
    pub name: &'a str,
    pub admin_email: &'a str,
    pub admin_name: &'a str,
    pub admin_password: Option<&'a str>,
    pub plan: Option<&'a str>,
    pub mode: &'a str,
    pub created_via: &'a str,
    pub trial_days: Option<i64>,
}

pub struct Provisioned {
    pub tenant_id: String,
    pub slug: String,
    pub name: String,
    pub mode: String,
    pub expires_at: Option<chrono::DateTime<Utc>>,
    pub admin_email: String,
    pub admin_password: String,
    pub plan_code: String,
}

fn new_id(prefix: &str) -> String {
    format!("{}_{}", prefix, &Uuid::new_v4().simple().to_string()[..12])
}

pub fn is_valid_tenant_slug(slug: &str) -> bool {
    let s = slug.trim().to_lowercase();
    if s.len() < 2 || s.len() > 63 {
        return false;
    }
    let bytes = s.as_bytes();
    if !bytes[0].is_ascii_alphanumeric() || !bytes[bytes.len() - 1].is_ascii_alphanumeric() {
        return false;
    }
    s.chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

pub async fn unrestrict_rls(tx: &mut Transaction<'_, Postgres>) -> Result<()> {
    sqlx::query("SELECT set_config('app.tenant_id', '', true)")
        .execute(&mut **tx)
        .await?;
    Ok(())
}

pub async fn provision_tenant(pool: &PgPool, input: ProvisionInput<'_>) -> Result<Provisioned> {
    let slug = input.slug.trim().to_lowercase();
    if !is_valid_tenant_slug(&slug) {
        bail!("Invalid tenant slug");
    }
    let mode = input.mode.trim().to_lowercase();
    if !matches!(mode.as_str(), "sandbox" | "audit" | "production") {
        bail!("Invalid tenant mode");
    }
    let via = input.created_via.trim().to_lowercase();
    if !matches!(via.as_str(), "self_serve" | "platform" | "convert") {
        bail!("Invalid created_via");
    }

    let mut tx = pool.begin().await?;
    unrestrict_rls(&mut tx).await?;

    let exists: Option<(String,)> =
        sqlx::query_as("SELECT id FROM tenants WHERE lower(slug) = lower($1)")
            .bind(&slug)
            .fetch_optional(&mut *tx)
            .await?;
    if exists.is_some() {
        bail!("Tenant slug already exists");
    }

    let now = Utc::now();
    let default_days: i64 = if mode == "audit" {
        std::env::var("AUDIT_DEFAULT_DAYS")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or(30)
    } else {
        std::env::var("SANDBOX_DEFAULT_DAYS")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or(14)
    };
    let ttl = if matches!(mode.as_str(), "sandbox" | "audit") {
        let days = input.trial_days.unwrap_or(default_days).max(1);
        Some(now + Duration::days(days))
    } else {
        None
    };

    let plan_code = input
        .plan
        .map(|p| p.trim().to_lowercase())
        .filter(|p| !p.is_empty())
        .unwrap_or_else(|| {
            if mode == "sandbox" {
                "starter".into()
            } else {
                "growth".into()
            }
        });

    let billing_status = if mode == "production" && ttl.is_none() {
        "active"
    } else {
        "trialing"
    };

    let tenant_id = new_id("t");
    let name = if input.name.trim().is_empty() {
        slug.clone()
    } else {
        input.name.trim().to_string()
    };

    sqlx::query(
        r#"INSERT INTO tenants (
             id, slug, name, status, plan, mode, created_via, expires_at, trial_ends_at, created_at
           ) VALUES ($1,$2,$3,'provisioning',$4,$5,$6,$7,$7,NOW())"#,
    )
    .bind(&tenant_id)
    .bind(&slug)
    .bind(&name)
    .bind(&plan_code)
    .bind(&mode)
    .bind(&via)
    .bind(ttl)
    .execute(&mut *tx)
    .await?;

    // Settings rows
    let _ = sqlx::query(
        "INSERT INTO brevo_settings (tenant_id, organization_name, sender_name) VALUES ($1,$2,$2) ON CONFLICT DO NOTHING",
    )
    .bind(&tenant_id)
    .bind(&name)
    .execute(&mut *tx)
    .await;

    let _ = sqlx::query("INSERT INTO ui_settings (tenant_id) VALUES ($1) ON CONFLICT DO NOTHING")
        .bind(&tenant_id)
        .execute(&mut *tx)
        .await;

    let _ = sqlx::query(
        r#"INSERT INTO crm_branding_settings (
             tenant_id, application_name, document_header,
             application_logo_url, favicon_url
           )
           VALUES ($1, $2, $2, $3, $4) ON CONFLICT DO NOTHING"#,
    )
    .bind(&tenant_id)
    .bind(&name)
    .bind(None::<String>)
    .bind(None::<String>)
    .execute(&mut *tx)
    .await;

    for code in MODULES {
        let _ = sqlx::query(
            r#"INSERT INTO tenant_modules (tenant_id, module_code, enabled)
               VALUES ($1, $2, true)
               ON CONFLICT (tenant_id, module_code) DO UPDATE SET enabled = true"#,
        )
        .bind(&tenant_id)
        .bind(code)
        .execute(&mut *tx)
        .await;
    }

    let password = input
        .admin_password
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            use rand::Rng;
            const CHARSET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#";
            let mut rng = rand::thread_rng();
            (0..16)
                .map(|_| CHARSET[rng.gen_range(0..CHARSET.len())] as char)
                .collect()
        });
    let hash = hash_password(&password)?;
    let admin_email = input.admin_email.trim().to_lowercase();
    let admin_name = if input.admin_name.trim().is_empty() {
        admin_email.clone()
    } else {
        input.admin_name.trim().to_string()
    };
    let user_id = new_id("u");

    sqlx::query(
        r#"INSERT INTO users (
             id, tenant_id, email, name, role, is_super_user, is_platform_admin,
             hashed_password, must_change_password, created_at
           ) VALUES ($1,$2,$3,$4,'admin',true,false,$5,true,NOW())"#,
    )
    .bind(&user_id)
    .bind(&tenant_id)
    .bind(&admin_email)
    .bind(&admin_name)
    .bind(&hash)
    .execute(&mut *tx)
    .await?;

    let sub_id = new_id("sub");
    let trial_for_sub = if billing_status == "trialing" {
        ttl
    } else {
        None
    };
    // Ensure plan exists; fall back to growth/starter
    let plan_ok: Option<(String,)> = sqlx::query_as("SELECT code FROM plans WHERE code = $1")
        .bind(&plan_code)
        .fetch_optional(&mut *tx)
        .await?;
    let plan_final = match plan_ok {
        Some((code,)) => code,
        // Requested plan missing: use the cheapest configured plan rather than assuming one exists.
        None => sqlx::query_scalar::<_, String>(
            "SELECT code FROM plans ORDER BY sort_order, code LIMIT 1",
        )
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| {
            anyhow::anyhow!("No subscription plans are configured (plans table is empty)")
        })?,
    };

    sqlx::query(
        r#"INSERT INTO tenant_subscriptions (id, tenant_id, plan_code, status, trial_ends_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,NOW())
           ON CONFLICT (tenant_id) DO UPDATE SET
             plan_code = EXCLUDED.plan_code,
             status = EXCLUDED.status,
             trial_ends_at = EXCLUDED.trial_ends_at,
             updated_at = NOW()"#,
    )
    .bind(&sub_id)
    .bind(&tenant_id)
    .bind(&plan_final)
    .bind(billing_status)
    .bind(trial_for_sub)
    .execute(&mut *tx)
    .await?;

    sqlx::query("UPDATE tenants SET status = 'active' WHERE id = $1")
        .bind(&tenant_id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;

    Ok(Provisioned {
        tenant_id,
        slug,
        name,
        mode,
        expires_at: ttl,
        admin_email,
        admin_password: password,
        plan_code: plan_final,
    })
}

pub fn tenant_login_url(slug: &str) -> String {
    let domain = std::env::var("ROOT_DOMAIN").unwrap_or_else(|_| "localhost".into());
    let domain = domain.trim_start_matches('.');
    let scheme = if domain.contains("localhost") {
        "http"
    } else {
        "https"
    };
    format!("{scheme}://{slug}.{domain}/login")
}

pub fn slugify_company(name: &str, suffix: &str) -> String {
    let base: String = name
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    let base = base
        .split('-')
        .filter(|p| !p.is_empty())
        .take(6)
        .collect::<Vec<_>>()
        .join("-");
    let base = if base.is_empty() {
        "demo".to_string()
    } else {
        base.chars().take(40).collect()
    };
    format!("{base}-{suffix}")
}
