//! Enquiry line items and per-user pricing persistence (moved from crm-api `routes::enquiries`).

use crate::persist::jstr as raw_jstr;
use serde_json::Value;
use sqlx::{Postgres, Transaction};

fn jstr(v: &Value, key: &str) -> Option<String> {
    raw_jstr(v, key).filter(|s| !s.is_empty())
}

pub async fn persist_line_items(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    enquiry_id: &str,
    body: &Value,
) -> Result<(), sqlx::Error> {
    let Some(items) = body.get("lineItems").and_then(|v| v.as_array()) else {
        return Ok(());
    };
    for (i, li) in items.iter().enumerate() {
        let lid =
            jstr(li, "id").unwrap_or_else(|| format!("eli_{}", uuid::Uuid::new_v4().simple()));
        let desc = jstr(li, "description").unwrap_or_else(|| format!("Line {}", i + 1));
        let qty = li
            .get("quantity")
            .and_then(|v| v.as_i64().or_else(|| v.as_f64().map(|f| f as i64)))
            .unwrap_or(1)
            .max(1) as i32;
        sqlx::query(
            r#"INSERT INTO enquiry_line_items (id, tenant_id, enquiry_id, position, description, quantity)
               VALUES ($1, $2, $3, $4, $5, $6)
               ON CONFLICT (id) DO UPDATE SET
                 description = EXCLUDED.description,
                 quantity = EXCLUDED.quantity,
                 position = EXCLUDED.position"#,
        )
        .bind(&lid)
        .bind(tenant_id)
        .bind(enquiry_id)
        .bind(i as i32)
        .bind(&desc)
        .bind(qty)
        .execute(&mut **tx)
        .await?;

        let assignees = li
            .get("assignedPricingUserIds")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        for uid_v in assignees {
            let Some(uid) = uid_v.as_str().map(str::trim).filter(|s| !s.is_empty()) else {
                continue;
            };
            sqlx::query(
                r#"INSERT INTO enquiry_line_item_pricing_users (line_item_id, user_id, tenant_id)
                   VALUES ($1, $2, $3) ON CONFLICT DO NOTHING"#,
            )
            .bind(&lid)
            .bind(uid)
            .bind(tenant_id)
            .execute(&mut **tx)
            .await?;
            sqlx::query(
                r#"INSERT INTO enquiry_pricing_users (enquiry_id, user_id, tenant_id)
                   VALUES ($1, $2, $3) ON CONFLICT DO NOTHING"#,
            )
            .bind(enquiry_id)
            .bind(uid)
            .bind(tenant_id)
            .execute(&mut **tx)
            .await?;
        }
    }

    if let Some(tags) = body.get("additionalServiceTags").and_then(|v| v.as_array()) {
        for t in tags {
            let Some(tag) = t.as_str().map(str::trim).filter(|s| !s.is_empty()) else {
                continue;
            };
            let _ = sqlx::query(
                r#"INSERT INTO enquiry_service_tags (tenant_id, enquiry_id, tag)
                   VALUES ($1, $2, $3) ON CONFLICT (enquiry_id, tag) DO NOTHING"#,
            )
            .bind(tenant_id)
            .bind(enquiry_id)
            .bind(&tag[..tag.len().min(128)])
            .execute(&mut **tx)
            .await;
        }
    }

    if let Some(uids) = body
        .get("assignedPricingUserIds")
        .and_then(|v| v.as_array())
    {
        for uid_v in uids {
            let Some(uid) = uid_v.as_str().map(str::trim).filter(|s| !s.is_empty()) else {
                continue;
            };
            sqlx::query(
                r#"INSERT INTO enquiry_pricing_users (enquiry_id, user_id, tenant_id)
                   VALUES ($1, $2, $3) ON CONFLICT DO NOTHING"#,
            )
            .bind(enquiry_id)
            .bind(uid)
            .bind(tenant_id)
            .execute(&mut **tx)
            .await?;
        }
    }
    Ok(())
}

pub async fn persist_pricing_by_user(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    enquiry_id: &str,
    pricing_by_user: &Value,
) -> Result<(), sqlx::Error> {
    let Some(by_user) = pricing_by_user.as_object() else {
        return Ok(());
    };
    for (user_id, by_line) in by_user {
        let Some(lines) = by_line.as_object() else {
            continue;
        };
        sqlx::query(
            "DELETE FROM enquiry_pricing_quotes WHERE enquiry_id = $1 AND user_id = $2 AND tenant_id = $3",
        )
        .bind(enquiry_id)
        .bind(user_id)
        .bind(tenant_id)
        .execute(&mut **tx)
        .await?;

        for (line_id, quotes) in lines {
            let Some(arr) = quotes.as_array() else {
                continue;
            };
            for (pos, q) in arr.iter().enumerate() {
                let qid = jstr(q, "id")
                    .unwrap_or_else(|| format!("epq_{}", uuid::Uuid::new_v4().simple()));
                let label = jstr(q, "label").unwrap_or_default();
                let amount = q
                    .get("amount")
                    .and_then(|v| v.as_f64())
                    .or_else(|| jstr(q, "amount").and_then(|s| s.parse().ok()))
                    .unwrap_or(0.0);
                let currency = jstr(q, "currency").unwrap_or_else(|| "USD".into());
                sqlx::query(
                    r#"INSERT INTO enquiry_pricing_quotes (
                        id, tenant_id, enquiry_id, line_item_id, user_id, position, label, amount, currency_code
                    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)"#,
                )
                .bind(&qid)
                .bind(tenant_id)
                .bind(enquiry_id)
                .bind(line_id)
                .bind(user_id)
                .bind(pos as i32)
                .bind(&label)
                .bind(amount)
                .bind(&currency)
                .execute(&mut **tx)
                .await?;
            }
        }
        sqlx::query(
            r#"INSERT INTO enquiry_pricing_users (enquiry_id, user_id, tenant_id)
               VALUES ($1, $2, $3) ON CONFLICT DO NOTHING"#,
        )
        .bind(enquiry_id)
        .bind(user_id)
        .bind(tenant_id)
        .execute(&mut **tx)
        .await?;
    }
    Ok(())
}
