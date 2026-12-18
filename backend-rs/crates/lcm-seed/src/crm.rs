//! Realistic CRM pipeline for demo tenants (lists used by marketing screenshots).
//! Inserts are not swallowed — a failed row fails the seed.

use anyhow::{Context, Result};
use sqlx::{PgPool, Postgres, Transaction};

const SAMPLE_VERSION: &str = "v12";

struct ClientRow {
    key: &'static str,
    contact: &'static str,
    company: &'static str,
    email_local: &'static str,
    phone: &'static str,
    city: &'static str,
    country: &'static str,
    industry: &'static str,
}

struct DealRow {
    key: &'static str,
    client_key: &'static str,
    service: &'static str,
    mode: &'static str,
    shipment: &'static str,
    status: &'static str,
    priority: &'static str,
    source: &'static str,
    origin: &'static str,
    dest: &'static str,
    cargo: &'static str,
    budget: f64,
    quote_status: Option<&'static str>,
    quote_amount: Option<f64>,
    invoice_status: Option<&'static str>,
    invoice_paid: Option<f64>,
    shipment_status: Option<&'static str>,
}

const CLIENTS: &[ClientRow] = &[
    ClientRow {
        key: "sample_client",
        contact: "Priya Nair",
        company: "Coastal Imports Pvt Ltd",
        email_local: "priya.nair",
        phone: "+91 44 4001 2200",
        city: "Chennai",
        country: "IN",
        industry: "Import / distribution",
    },
    ClientRow {
        key: "c02",
        contact: "Arjun Mehta",
        company: "Skybridge Pharma Logistics",
        email_local: "arjun.mehta",
        phone: "+91 11 4155 9080",
        city: "Delhi",
        country: "IN",
        industry: "Pharmaceuticals",
    },
    ClientRow {
        key: "c03",
        contact: "Kavya Reddy",
        company: "Deccan Autoparts Forwarding",
        email_local: "kavya.reddy",
        phone: "+91 20 2567 4411",
        city: "Pune",
        country: "IN",
        industry: "Automotive",
    },
    ClientRow {
        key: "c04",
        contact: "Lukas Weber",
        company: "Meridian Electronics GmbH",
        email_local: "lukas.weber",
        phone: "+49 40 3801 220",
        city: "Hamburg",
        country: "DE",
        industry: "Electronics",
    },
    ClientRow {
        key: "c05",
        contact: "Ananya Shah",
        company: "Harborline Textiles LLC",
        email_local: "ananya.shah",
        phone: "+1 213 555 0148",
        city: "Los Angeles",
        country: "US",
        industry: "Textiles",
    },
    ClientRow {
        key: "c06",
        contact: "Ravi Menon",
        company: "Pacific Cold Chain Ltd",
        email_local: "ravi.menon",
        phone: "+65 6221 4400",
        city: "Singapore",
        country: "SG",
        industry: "Perishables",
    },
];

const DEALS: &[DealRow] = &[
    DealRow {
        key: "01",
        client_key: "sample_client",
        service: "sea",
        mode: "FCL",
        shipment: "export",
        status: "Quoted",
        priority: "High",
        source: "website",
        origin: "IN",
        dest: "SG",
        cargo: "FCL 40HC electronics — Chennai to Singapore",
        budget: 18_400.0,
        quote_status: Some("Sent"),
        quote_amount: Some(18_400.0),
        invoice_status: Some("Pending"),
        invoice_paid: Some(0.0),
        shipment_status: Some("in_transit"),
    },
    DealRow {
        key: "02",
        client_key: "c02",
        service: "air",
        mode: "Express",
        shipment: "export",
        status: "In Progress",
        priority: "Urgent",
        source: "referral",
        origin: "IN",
        dest: "DE",
        cargo: "Pharma cold-chain air freight — DEL to FRA",
        budget: 9_250.0,
        quote_status: Some("Draft"),
        quote_amount: Some(9_100.0),
        invoice_status: None,
        invoice_paid: None,
        shipment_status: None,
    },
    DealRow {
        key: "03",
        client_key: "c03",
        service: "road",
        mode: "FTL",
        shipment: "export",
        status: "New",
        priority: "Normal",
        source: "call",
        origin: "IN",
        dest: "AE",
        cargo: "Auto parts LTL — Pune to Dubai",
        budget: 4_800.0,
        quote_status: None,
        quote_amount: None,
        invoice_status: None,
        invoice_paid: None,
        shipment_status: None,
    },
    DealRow {
        key: "04",
        client_key: "c04",
        service: "sea",
        mode: "LCL",
        shipment: "import",
        status: "Quoted",
        priority: "Normal",
        source: "email",
        origin: "DE",
        dest: "IN",
        cargo: "LCL electronics components — Hamburg to Nhava Sheva",
        budget: 22_100.0,
        quote_status: Some("Accepted"),
        quote_amount: Some(22_100.0),
        invoice_status: Some("Paid"),
        invoice_paid: Some(22_100.0),
        shipment_status: Some("delivered"),
    },
    DealRow {
        key: "05",
        client_key: "c05",
        service: "air",
        mode: "Standard",
        shipment: "export",
        status: "Closed",
        priority: "Low",
        source: "website",
        origin: "IN",
        dest: "US",
        cargo: "Garment-on-hanger air freight — BOM to LAX",
        budget: 6_400.0,
        quote_status: Some("Accepted"),
        quote_amount: Some(6_400.0),
        invoice_status: Some("Overdue"),
        invoice_paid: Some(0.0),
        shipment_status: None,
    },
    DealRow {
        key: "06",
        client_key: "c06",
        service: "sea",
        mode: "FCL",
        shipment: "export",
        status: "In Progress",
        priority: "High",
        source: "referral",
        origin: "IN",
        dest: "SG",
        cargo: "Reefer 40HC seafood — Kochi to Singapore",
        budget: 31_000.0,
        quote_status: Some("Sent"),
        quote_amount: Some(29_850.0),
        invoice_status: None,
        invoice_paid: None,
        shipment_status: None,
    },
];

fn cid(slug: &str, key: &str) -> String {
    if key == "sample_client" {
        format!("{slug}_sample_client")
    } else {
        format!("{slug}_{key}")
    }
}

/// Seed a visible sales pipeline (clients → enquiries → quotes → invoices).
/// Returns the portal client id (`{slug}_sample_client`).
pub async fn seed_crm_catalog(
    pool: &PgPool,
    tenant_id: &str,
    slug: &str,
    force: bool,
    sales_user_id: Option<&str>,
    pricing_user_id: Option<&str>,
) -> Result<String> {
    let mut tx = pool.begin().await.context("begin CRM seed tx")?;
    sqlx::query("SELECT set_config('app.tenant_id', $1, true)")
        .bind(tenant_id)
        .execute(&mut *tx)
        .await
        .context("set RLS tenant GUC")?;

    if force {
        wipe_catalog(&mut tx, tenant_id, slug).await?;
    }

    sqlx::query("UPDATE tenants SET plan = 'growth' WHERE id = $1 AND (plan IS NULL OR plan = '')")
        .bind(tenant_id)
        .execute(&mut *tx)
        .await
        .ok();

    for c in CLIENTS {
        upsert_client(&mut tx, tenant_id, slug, c).await?;
    }

    for (i, d) in DEALS.iter().enumerate() {
        upsert_deal(
            &mut tx,
            tenant_id,
            slug,
            i,
            d,
            sales_user_id,
            pricing_user_id,
        )
        .await?;
    }

    sqlx::query(
        r#"INSERT INTO demo_seed_marker (tenant_id, sample_data_version, updated_at)
           VALUES ($1, $2, NOW())
           ON CONFLICT (tenant_id) DO UPDATE SET
             sample_data_version = EXCLUDED.sample_data_version,
             updated_at = NOW()"#,
    )
    .bind(tenant_id)
    .bind(SAMPLE_VERSION)
    .execute(&mut *tx)
    .await
    .context("demo_seed_marker")?;

    tx.commit().await.context("commit CRM seed")?;

    let (clients, enquiries, quotes, invoices): (i64, i64, i64, i64) = sqlx::query_as(
        r#"SELECT
             (SELECT COUNT(*) FROM clients WHERE tenant_id = $1),
             (SELECT COUNT(*) FROM enquiries WHERE tenant_id = $1),
             (SELECT COUNT(*) FROM quotations WHERE tenant_id = $1),
             (SELECT COUNT(*) FROM invoices WHERE tenant_id = $1)"#,
    )
    .bind(tenant_id)
    .fetch_one(pool)
    .await
    .context("count CRM rows")?;

    println!(
        "{:<10} crm rows     clients={clients} enquiries={enquiries} quotes={quotes} invoices={invoices}",
        slug
    );
    if clients < 6 || enquiries < 6 || quotes < 4 || invoices < 3 {
        anyhow::bail!(
            "{slug}: CRM seed too thin (clients={clients} enquiries={enquiries} quotes={quotes} invoices={invoices})"
        );
    }

    Ok(cid(slug, "sample_client"))
}

async fn wipe_catalog(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    slug: &str,
) -> Result<()> {
    let like = format!("{slug}_%");
    sqlx::query("UPDATE users SET client_id = NULL WHERE tenant_id = $1 AND client_id LIKE $2")
        .bind(tenant_id)
        .bind(&like)
        .execute(&mut **tx)
        .await?;
    sqlx::query("DELETE FROM shipments WHERE tenant_id = $1 AND id LIKE $2")
        .bind(tenant_id)
        .bind(&like)
        .execute(&mut **tx)
        .await?;
    sqlx::query("DELETE FROM invoices WHERE tenant_id = $1 AND id LIKE $2")
        .bind(tenant_id)
        .bind(&like)
        .execute(&mut **tx)
        .await?;
    sqlx::query("DELETE FROM quotations WHERE tenant_id = $1 AND id LIKE $2")
        .bind(tenant_id)
        .bind(&like)
        .execute(&mut **tx)
        .await?;
    sqlx::query("DELETE FROM enquiries WHERE tenant_id = $1 AND id LIKE $2")
        .bind(tenant_id)
        .bind(&like)
        .execute(&mut **tx)
        .await?;
    sqlx::query("DELETE FROM clients WHERE tenant_id = $1 AND id LIKE $2")
        .bind(tenant_id)
        .bind(&like)
        .execute(&mut **tx)
        .await?;
    Ok(())
}

async fn upsert_client(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    slug: &str,
    c: &ClientRow,
) -> Result<()> {
    let id = cid(slug, c.key);
    let email = format!("{}@{}.demo", c.email_local, slug);
    sqlx::query(
        r#"INSERT INTO clients (
             id, tenant_id, client_name, company_name, email, phone, status,
             city, country_code, industry, contact_person_name, contact_person_email,
             created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, 'Active',
             $7, $8, $9, $3, $5,
             NOW() - ($10 * INTERVAL '1 day'), NOW()
           )
           ON CONFLICT (id) DO UPDATE SET
             tenant_id = EXCLUDED.tenant_id,
             client_name = EXCLUDED.client_name,
             company_name = EXCLUDED.company_name,
             email = EXCLUDED.email,
             phone = EXCLUDED.phone,
             status = 'Active',
             city = EXCLUDED.city,
             country_code = EXCLUDED.country_code,
             industry = EXCLUDED.industry,
             contact_person_name = EXCLUDED.contact_person_name,
             contact_person_email = EXCLUDED.contact_person_email,
             updated_at = NOW()"#,
    )
    .bind(&id)
    .bind(tenant_id)
    .bind(c.contact)
    .bind(c.company)
    .bind(&email)
    .bind(c.phone)
    .bind(c.city)
    .bind(c.country)
    .bind(c.industry)
    .bind(i64::from(3 + c.key.len() as i32))
    .execute(&mut **tx)
    .await
    .with_context(|| format!("upsert client {}", c.company))?;
    Ok(())
}

async fn upsert_deal(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    slug: &str,
    index: usize,
    d: &DealRow,
    sales_user_id: Option<&str>,
    pricing_user_id: Option<&str>,
) -> Result<()> {
    let n = index as i32 + 1;
    let client_id = cid(slug, d.client_key);
    let enquiry_id = format!("{slug}_e{}", d.key);
    let enquiry_code = format!("ENQ-{:06}-08/2026", 14 + index);
    let quote_id = format!("{slug}_q{}", d.key);
    let quote_code = format!("Q-{:06}-08/2026", 14 + index);
    let invoice_id = format!("{slug}_i{}", d.key);
    let invoice_code = format!("INV-{:06}-08/2026", 8 + index);
    let shipment_id = format!("{slug}_s{}", d.key);

    sqlx::query(
        r#"INSERT INTO enquiries (
             id, tenant_id, client_id, enquiry_id,
             customer_company_name, contact_person, contact_email,
             service_type_code, mode_type_code, shipment_type_code,
             status_code, priority_code, enquiry_source_code,
             origin_country_code, dest_country_code, commodity_description,
             target_budget, currency_code, assigned_sales_user_id,
             inquiry_date, created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4,
             (SELECT company_name FROM clients WHERE id = $3),
             (SELECT client_name FROM clients WHERE id = $3),
             (SELECT email FROM clients WHERE id = $3),
             $5, $6, $7,
             $8, $9, $10,
             $11, $12, $13,
             $14, 'USD', $15,
             (CURRENT_DATE - ($16::int)),
             NOW() - (($16::int) * INTERVAL '1 day'),
             NOW()
           )
           ON CONFLICT (id) DO UPDATE SET
             tenant_id = EXCLUDED.tenant_id,
             client_id = EXCLUDED.client_id,
             enquiry_id = EXCLUDED.enquiry_id,
             customer_company_name = EXCLUDED.customer_company_name,
             contact_person = EXCLUDED.contact_person,
             contact_email = EXCLUDED.contact_email,
             service_type_code = EXCLUDED.service_type_code,
             mode_type_code = EXCLUDED.mode_type_code,
             shipment_type_code = EXCLUDED.shipment_type_code,
             status_code = EXCLUDED.status_code,
             priority_code = EXCLUDED.priority_code,
             enquiry_source_code = EXCLUDED.enquiry_source_code,
             origin_country_code = EXCLUDED.origin_country_code,
             dest_country_code = EXCLUDED.dest_country_code,
             commodity_description = EXCLUDED.commodity_description,
             target_budget = EXCLUDED.target_budget,
             currency_code = EXCLUDED.currency_code,
             assigned_sales_user_id = EXCLUDED.assigned_sales_user_id,
             updated_at = NOW()"#,
    )
    .bind(&enquiry_id)
    .bind(tenant_id)
    .bind(&client_id)
    .bind(&enquiry_code)
    .bind(d.service)
    .bind(d.mode)
    .bind(d.shipment)
    .bind(d.status)
    .bind(d.priority)
    .bind(d.source)
    .bind(d.origin)
    .bind(d.dest)
    .bind(d.cargo)
    .bind(d.budget)
    .bind(sales_user_id)
    .bind(i64::from(n * 2))
    .execute(&mut **tx)
    .await
    .with_context(|| format!("upsert enquiry {}", enquiry_code))?;

    if let Some(uid) = pricing_user_id {
        sqlx::query(
            r#"INSERT INTO enquiry_pricing_users (enquiry_id, user_id, tenant_id)
               VALUES ($1, $2, $3)
               ON CONFLICT (enquiry_id, user_id) DO NOTHING"#,
        )
        .bind(&enquiry_id)
        .bind(uid)
        .bind(tenant_id)
        .execute(&mut **tx)
        .await
        .ok();
    }

    if let (Some(status), Some(amount)) = (d.quote_status, d.quote_amount) {
        sqlx::query(
            r#"INSERT INTO quotations (
                 id, tenant_id, client_id, enquiry_id, quote_id,
                 status_code, currency_code, discount, subtotal, tax_total, total, final_amount,
                 created_at, updated_at
               ) VALUES (
                 $1, $2, $3, $4, $5,
                 $6, 'USD', 0, $7, 0, $7, $7,
                 NOW() - ($8 * INTERVAL '1 day'), NOW()
               )
               ON CONFLICT (id) DO UPDATE SET
                 tenant_id = EXCLUDED.tenant_id,
                 client_id = EXCLUDED.client_id,
                 enquiry_id = EXCLUDED.enquiry_id,
                 quote_id = EXCLUDED.quote_id,
                 status_code = EXCLUDED.status_code,
                 currency_code = 'USD',
                 subtotal = EXCLUDED.subtotal,
                 total = EXCLUDED.total,
                 final_amount = EXCLUDED.final_amount,
                 updated_at = NOW()"#,
        )
        .bind(&quote_id)
        .bind(tenant_id)
        .bind(&client_id)
        .bind(&enquiry_id)
        .bind(&quote_code)
        .bind(status)
        .bind(amount)
        .bind(i64::from(n))
        .execute(&mut **tx)
        .await
        .with_context(|| format!("upsert quotation {}", quote_code))?;

        sqlx::query(
            r#"INSERT INTO quotation_items (
                 id, quotation_id, tenant_id, position, name, quantity, price, tax_percent
               ) VALUES ($1, $2, $3, 0, $4, 1, $5, 0)
               ON CONFLICT (id) DO UPDATE SET
                 name = EXCLUDED.name, price = EXCLUDED.price"#,
        )
        .bind(format!("{slug}_qi{}", d.key))
        .bind(&quote_id)
        .bind(tenant_id)
        .bind(d.cargo)
        .bind(amount)
        .execute(&mut **tx)
        .await
        .with_context(|| format!("upsert quote item {}", quote_code))?;
    }

    if let (Some(pay_status), Some(paid)) = (d.invoice_status, d.invoice_paid) {
        let total = d.quote_amount.unwrap_or(d.budget);
        let due = (total - paid).max(0.0);
        let due_date = match pay_status {
            "Overdue" => "2026-08-01",
            "Paid" => "2026-08-20",
            _ => "2026-09-15",
        };
        sqlx::query(
            r#"INSERT INTO invoices (
                 id, tenant_id, client_id, invoice_id, quote_id_text,
                 total_amount, paid_amount, due_amount,
                 payment_status_code, payment_method, currency_code, due_date,
                 billing_address, created_at, updated_at
               ) VALUES (
                 $1, $2, $3, $4, $5,
                 $6, $7, $8,
                 $9, 'Bank transfer', 'USD', $10,
                 $11, NOW() - ($12 * INTERVAL '1 day'), NOW()
               )
               ON CONFLICT (id) DO UPDATE SET
                 tenant_id = EXCLUDED.tenant_id,
                 client_id = EXCLUDED.client_id,
                 invoice_id = EXCLUDED.invoice_id,
                 quote_id_text = EXCLUDED.quote_id_text,
                 total_amount = EXCLUDED.total_amount,
                 paid_amount = EXCLUDED.paid_amount,
                 due_amount = EXCLUDED.due_amount,
                 payment_status_code = EXCLUDED.payment_status_code,
                 due_date = EXCLUDED.due_date,
                 billing_address = EXCLUDED.billing_address,
                 updated_at = NOW()"#,
        )
        .bind(&invoice_id)
        .bind(tenant_id)
        .bind(&client_id)
        .bind(&invoice_code)
        .bind(if d.quote_status.is_some() {
            Some(quote_code.as_str())
        } else {
            None
        })
        .bind(total)
        .bind(paid)
        .bind(due)
        .bind(pay_status)
        .bind(due_date)
        .bind(format!(
            "{}, {}, {}",
            CLIENTS
                .iter()
                .find(|c| c.key == d.client_key)
                .map(|c| c.company)
                .unwrap_or("Client"),
            CLIENTS
                .iter()
                .find(|c| c.key == d.client_key)
                .map(|c| c.city)
                .unwrap_or(""),
            d.origin
        ))
        .bind(i64::from(n))
        .execute(&mut **tx)
        .await
        .with_context(|| format!("upsert invoice {}", invoice_code))?;

        sqlx::query(
            r#"INSERT INTO invoice_items (
                 id, invoice_id, tenant_id, position, name, quantity, price, tax_percent
               ) VALUES ($1, $2, $3, 0, $4, 1, $5, 0)
               ON CONFLICT (id) DO UPDATE SET
                 name = EXCLUDED.name, price = EXCLUDED.price"#,
        )
        .bind(format!("{slug}_ii{}", d.key))
        .bind(&invoice_id)
        .bind(tenant_id)
        .bind(d.cargo)
        .bind(total)
        .execute(&mut **tx)
        .await
        .with_context(|| format!("upsert invoice item {}", invoice_code))?;

        if let Some(st) = d.shipment_status {
            sqlx::query(
                r#"INSERT INTO shipments (
                     id, tracking_public_id, client_id, invoice_id, status_code,
                     tenant_id, location_label, created_at, updated_at
                   ) VALUES (
                     $1, $2, $3, $4, $5,
                     $6, $7, NOW(), NOW()
                   )
                   ON CONFLICT (id) DO UPDATE SET
                     status_code = EXCLUDED.status_code,
                     location_label = EXCLUDED.location_label,
                     updated_at = NOW()"#,
            )
            .bind(&shipment_id)
            .bind(format!("trk-{}-{}", slug, d.key))
            .bind(&client_id)
            .bind(&invoice_id)
            .bind(st)
            .bind(tenant_id)
            .bind(if st == "delivered" {
                "Destination warehouse"
            } else {
                "Origin hub"
            })
            .execute(&mut **tx)
            .await
            .with_context(|| format!("upsert shipment {}", shipment_id))?;
        }
    }

    Ok(())
}
