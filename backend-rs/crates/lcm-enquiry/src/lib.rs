//! Enquiry domain logic shared by crm-api handlers, enquiry-draft approval (manual and automatic)
//! and document ingest. Keeping one write path means every enquiry — typed by a user, committed
//! from a document, or approved from an inbound message — goes through the same CRM rules.

pub mod automation;
pub mod items;
pub mod notify;
pub mod numbering;
pub mod persist;

pub use items::{persist_line_items, persist_pricing_by_user};
pub use persist::{jstr, persist_cargo_lines, persist_enquiry_columns};

use anyhow::{Context, Result};
use serde_json::Value;
use sqlx::{Postgres, Transaction};

fn s(body: &Value, key: &str) -> Option<String> {
    jstr(body, key).filter(|v| !v.is_empty())
}

/// Create an enquiry from an SPA-shaped `EnquiryWrite` JSON body inside the caller's
/// (tenant-scoped, RLS-enforced) transaction. Returns the new enquiry id. The caller commits.
pub async fn create_enquiry(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    body: &Value,
) -> Result<String> {
    let id = s(body, "id").unwrap_or_else(|| format!("e_{}", uuid::Uuid::new_v4().simple()));
    let commodity = s(body, "commodityDescription").or_else(|| s(body, "description"));
    let status = s(body, "status").unwrap_or_else(|| "New".into());
    // The server numbers enquiries (ENQ-000123-11/2026) unless a number was typed in.
    let enquiry_no = match s(body, "enquiryId")
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
    {
        Some(v) => v,
        None => numbering::next_code(tx, tenant_id, numbering::DocKind::Enquiry)
            .await
            .context("enquiry number")?,
    };

    sqlx::query(
        r#"INSERT INTO enquiries (
            id, tenant_id, client_id, enquiry_id, commodity_description,
            service_type_code, shipment_type_code, status_code, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())"#,
    )
    .bind(&id)
    .bind(tenant_id)
    .bind(s(body, "clientId"))
    .bind(&enquiry_no)
    .bind(&commodity)
    .bind(s(body, "serviceType"))
    .bind(s(body, "shipmentType"))
    .bind(&status)
    .execute(&mut **tx)
    .await
    .context("insert enquiry")?;

    persist_enquiry_columns(tx, tenant_id, &id, body)
        .await
        .context("persist enquiry columns")?;
    persist_cargo_lines(tx, tenant_id, &id, body)
        .await
        .context("persist cargo lines")?;
    persist_line_items(tx, tenant_id, &id, body)
        .await
        .context("persist line items")?;
    if let Some(pbu) = body.get("pricingByUser") {
        persist_pricing_by_user(tx, tenant_id, &id, pbu)
            .await
            .context("persist pricing")?;
    }
    Ok(id)
}
