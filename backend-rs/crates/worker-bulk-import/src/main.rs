use anyhow::{bail, Result};
use calamine::{Data, Reader, Xlsx};
use lcm_db::DbConfig;
use lcm_kafka::{bus_from_env, Bus, TOPIC_BULK_IMPORT};
use serde_json::json;
use sqlx::PgPool;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};
use uuid::Uuid;

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::new("info"))
        .with(tracing_subscriber::fmt::layer())
        .init();

    let cfg = DbConfig::from_env();
    let pool = lcm_db::connect_pool(&cfg).await?;
    let bus = bus_from_env().await?;
    tracing::info!(topic = TOPIC_BULK_IMPORT, "worker-bulk-import started");

    loop {
        match &bus {
            Bus::Redis(rb) => {
                let msgs = rb
                    .read_group(TOPIC_BULK_IMPORT, "bulk-import", "worker-1", 10)
                    .await
                    .unwrap_or_default();
                for (id, env) in msgs {
                    if let Some(job_id) = env.payload.get("jobId").and_then(|v| v.as_str()) {
                        if let Err(e) = process_job(&pool, job_id).await {
                            tracing::error!(job_id, error = %e, "bulk import failed");
                            let _ = sqlx::query(
                                r#"UPDATE bulk_import_jobs
                                   SET status = 'failed', error_message = $2, completed_at = NOW(), updated_at = NOW()
                                   WHERE id = $1"#,
                            )
                            .bind(job_id)
                            .bind(e.to_string())
                            .execute(&pool)
                            .await;
                        }
                    }
                    let _ = rb.ack(TOPIC_BULK_IMPORT, "bulk-import", &id).await;
                }
            }
            Bus::Local(local) => {
                let mut rx = local.subscribe();
                if let Ok(env) = rx.recv().await {
                    if env.topic == TOPIC_BULK_IMPORT {
                        if let Some(job_id) = env.payload.get("jobId").and_then(|v| v.as_str()) {
                            let _ = process_job(&pool, job_id).await;
                        }
                    }
                }
            }
        }
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    }
}

async fn process_job(pool: &PgPool, job_id: &str) -> Result<()> {
    let job = sqlx::query_as::<_, (String, String, bool, String)>(
        r#"SELECT tenant_id, entity_type, COALESCE(cancel_requested,false), source_file_path
           FROM bulk_import_jobs WHERE id = $1"#,
    )
    .bind(job_id)
    .fetch_optional(pool)
    .await?;

    let Some((tenant_id, entity_type, cancel_requested, source_path)) = job else {
        bail!("job not found");
    };
    if cancel_requested {
        sqlx::query(
            "UPDATE bulk_import_jobs SET status = 'cancelled', completed_at = NOW(), updated_at = NOW() WHERE id = $1",
        )
        .bind(job_id)
        .execute(pool)
        .await?;
        return Ok(());
    }

    sqlx::query(
        "UPDATE bulk_import_jobs SET status = 'running', started_at = COALESCE(started_at, NOW()), updated_at = NOW() WHERE id = $1",
    )
    .bind(job_id)
    .execute(pool)
    .await?;

    let bytes = tokio::fs::read(&source_path).await?;
    let rows = parse_clients_xlsx(&bytes)?;
    let mut success = 0i32;
    let mut rejected = 0i32;
    let mut rejected_rows: Vec<(usize, String, serde_json::Value)> = Vec::new();

    for (idx, row) in rows.iter().enumerate() {
        let cancelled: bool = sqlx::query_scalar(
            "SELECT COALESCE(cancel_requested,false) FROM bulk_import_jobs WHERE id = $1",
        )
        .bind(job_id)
        .fetch_one(pool)
        .await
        .unwrap_or(false);
        if cancelled {
            sqlx::query(
                "UPDATE bulk_import_jobs SET status = 'cancelled', completed_at = NOW(), updated_at = NOW() WHERE id = $1",
            )
            .bind(job_id)
            .execute(pool)
            .await?;
            return Ok(());
        }

        match import_client_row(pool, &tenant_id, &entity_type, row).await {
            Ok(()) => success += 1,
            Err(e) => {
                rejected += 1;
                tracing::warn!(job_id, row = idx, error = %e, "row rejected");
                // Spreadsheet row number: header is row 1, data starts at row 2.
                rejected_rows.push((idx + 2, format!("{e:#}"), row.clone()));
            }
        }
        let processed = (idx as i32) + 1;
        let _ = sqlx::query(
            r#"UPDATE bulk_import_jobs SET
                processed_rows = $2, success_count = $3, rejected_count = $4,
                total_rows = GREATEST(total_rows, $5), updated_at = NOW()
               WHERE id = $1"#,
        )
        .bind(job_id)
        .bind(processed)
        .bind(success)
        .bind(rejected)
        .bind(rows.len() as i32)
        .execute(pool)
        .await;
    }

    if !rejected_rows.is_empty() {
        let dir = std::path::Path::new(&source_path)
            .parent()
            .map(|p| p.to_path_buf())
            .unwrap_or_else(|| std::path::PathBuf::from("."));
        let out = dir.join(format!("{job_id}-rejected.csv"));
        match tokio::fs::write(&out, rejections_csv(&rejected_rows)).await {
            Ok(()) => {
                let _ = sqlx::query(
                    "UPDATE bulk_import_jobs SET rejection_file_path = $2 WHERE id = $1",
                )
                .bind(job_id)
                .bind(out.to_string_lossy().to_string())
                .execute(pool)
                .await;
            }
            Err(e) => tracing::error!(job_id, error = %e, "could not write rejected-rows file"),
        }
    }

    sqlx::query(
        r#"UPDATE bulk_import_jobs SET
            status = 'completed', completed_at = NOW(), updated_at = NOW(),
            processed_rows = $2, success_count = $3, rejected_count = $4
           WHERE id = $1"#,
    )
    .bind(job_id)
    .bind(rows.len() as i32)
    .bind(success)
    .bind(rejected)
    .execute(pool)
    .await?;

    tracing::info!(job_id, success, rejected, "bulk import completed");
    Ok(())
}

fn parse_clients_xlsx(bytes: &[u8]) -> Result<Vec<serde_json::Value>> {
    let cursor = std::io::Cursor::new(bytes);
    let mut workbook = Xlsx::new(cursor)?;
    let range = match workbook.worksheet_range("Data") {
        Ok(r) => r,
        Err(_) => workbook
            .worksheet_range_at(0)
            .ok_or_else(|| anyhow::anyhow!("workbook has no sheets"))??,
    };
    let mut rows_iter = range.rows();
    let header = rows_iter
        .next()
        .ok_or_else(|| anyhow::anyhow!("empty sheet"))?;
    let headers: Vec<String> = header
        .iter()
        .map(|c| cell_string(c).trim().to_string())
        .collect();

    let mut out = Vec::new();
    for row in rows_iter {
        let mut obj = serde_json::Map::new();
        let mut any = false;
        for (i, cell) in row.iter().enumerate() {
            let key = headers.get(i).cloned().unwrap_or_else(|| format!("col{i}"));
            if key.is_empty() {
                continue;
            }
            let val = cell_string(cell);
            if !val.trim().is_empty() {
                any = true;
            }
            obj.insert(key, json!(val));
        }
        if any {
            out.push(Value::Object(obj));
        }
    }
    Ok(out)
}

fn cell_string(c: &Data) -> String {
    match c {
        Data::Empty => String::new(),
        Data::String(s) => s.clone(),
        Data::Float(f) => f.to_string(),
        Data::Int(i) => i.to_string(),
        Data::Bool(b) => b.to_string(),
        Data::DateTime(dt) => format!("{dt:?}"),
        Data::DateTimeIso(s) | Data::DurationIso(s) => s.clone(),
        Data::Error(e) => format!("ERR:{e:?}"),
    }
}

use serde_json::Value;

async fn import_client_row(
    pool: &PgPool,
    tenant_id: &str,
    entity_type: &str,
    row: &Value,
) -> Result<()> {
    if entity_type != "clients" && entity_type != "client" {
        bail!("unsupported entity_type: {entity_type}");
    }
    let id = row
        .get("id")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("c_{}", Uuid::new_v4().simple()));
    let name = row
        .get("clientName")
        .or_else(|| row.get("name"))
        .or_else(|| row.get("companyName"))
        .and_then(|v| v.as_str())
        .unwrap_or("Imported client");
    let email = row
        .get("email")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("imported@example.com");
    let phone = row
        .get("phone")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("-");
    let company = row
        .get("companyName")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let status = row
        .get("status")
        .and_then(|v| v.as_str())
        .unwrap_or("Active");
    sqlx::query(
        r#"INSERT INTO clients (id, tenant_id, client_name, company_name, email, phone, status, created_at)
           VALUES ($1, $2, $3, NULLIF($4,''), $5, $6, $7, NOW())
           ON CONFLICT (id) DO UPDATE SET
             client_name = EXCLUDED.client_name,
             company_name = COALESCE(EXCLUDED.company_name, clients.company_name),
             email = EXCLUDED.email,
             phone = EXCLUDED.phone,
             status = EXCLUDED.status"#,
    )
    .bind(&id)
    .bind(tenant_id)
    .bind(name)
    .bind(company)
    .bind(email)
    .bind(phone)
    .bind(status)
    .execute(pool)
    .await?;
    Ok(())
}

/// CSV of rejected rows: spreadsheet row number, reason, then the original columns.
/// Cells that a spreadsheet would treat as formulas are prefixed with `'` (CSV injection).
fn rejections_csv(rows: &[(usize, String, serde_json::Value)]) -> String {
    let mut cols: Vec<String> = Vec::new();
    for (_, _, v) in rows {
        if let Some(o) = v.as_object() {
            for k in o.keys() {
                if !cols.contains(k) {
                    cols.push(k.clone());
                }
            }
        }
    }
    fn cell(s: &str) -> String {
        let s = if s.starts_with(['=', '+', '-', '@', '\t', '\r']) {
            format!("'{s}")
        } else {
            s.to_string()
        };
        format!("\"{}\"", s.replace('"', "\"\""))
    }
    let mut out = String::from("\u{feff}");
    let mut header = vec![cell("row"), cell("error")];
    header.extend(cols.iter().map(|c| cell(c)));
    out.push_str(&header.join(","));
    out.push_str("\r\n");
    for (n, err, v) in rows {
        let mut line = vec![cell(&n.to_string()), cell(err)];
        for c in &cols {
            let val = match v.get(c) {
                Some(serde_json::Value::String(s)) => s.clone(),
                Some(serde_json::Value::Null) | None => String::new(),
                Some(other) => other.to_string(),
            };
            line.push(cell(&val));
        }
        out.push_str(&line.join(","));
        out.push_str("\r\n");
    }
    out
}

#[cfg(test)]
mod rejection_tests {
    use super::rejections_csv;
    use serde_json::json;

    #[test]
    fn csv_has_reason_row_numbers_and_neutralises_formulas() {
        let csv = rejections_csv(&[
            (
                2,
                "email: invalid".into(),
                json!({"companyName": "=HYPERLINK(\"x\")", "email": "bad"}),
            ),
            (
                5,
                "duplicate".into(),
                json!({"companyName": "Acme, \"Ltd\""}),
            ),
        ]);
        let lines: Vec<&str> = csv.trim_start_matches('\u{feff}').split("\r\n").collect();
        assert_eq!(lines[0], "\"row\",\"error\",\"companyName\",\"email\"");
        assert!(lines[1].starts_with("\"2\",\"email: invalid\",\"'=HYPERLINK"));
        assert!(lines[2].contains("\"Acme, \"\"Ltd\"\"\""));
    }
}
