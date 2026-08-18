//! Persist extract results onto doc_extract_jobs / doc_extract_files.

use crate::config::ExtractConfig;
use crate::extract::extract_bytes_with;
use crate::llm::{llm_client_from_config, LlmClient};
use anyhow::{bail, Result};
use serde_json::{json, Value};
use sqlx::PgPool;

pub const LOW_CONFIDENCE: f64 = 0.85;

#[derive(Debug, Clone)]
pub struct JobRow {
    pub id: String,
    pub tenant_id: String,
    pub status: String,
    pub filename: Option<String>,
    pub file_count: i32,
    pub progress_percent: i32,
    pub error: Option<String>,
    pub created_by: Option<String>,
    pub enquiry_id: Option<String>,
}

#[derive(Debug, Clone)]
pub struct FileRow {
    pub id: String,
    pub job_id: String,
    pub filename: String,
    pub content_type: Option<String>,
    pub source_path: String,
    pub status: String,
    pub document_type: Option<String>,
    pub extractor: Option<String>,
    pub result_json: Option<Value>,
    pub confidence_json: Option<Value>,
    pub error: Option<String>,
    pub byte_size: Option<i64>,
    pub enquiry_id: Option<String>,
}

pub fn job_json(job: &JobRow, files: &[Value]) -> Value {
    json!({
        "id": job.id,
        "jobId": job.id,
        "status": job.status,
        "filename": job.filename,
        "fileCount": job.file_count,
        "progressPercent": job.progress_percent,
        "error": job.error,
        "createdBy": job.created_by,
        "enquiryId": job.enquiry_id,
        "files": files,
    })
}

pub fn file_json(f: &FileRow) -> Value {
    let confidence = f.confidence_json.clone().unwrap_or(json!({}));
    let needs_review = any_low_confidence(&confidence);
    json!({
        "id": f.id,
        "jobId": f.job_id,
        "filename": f.filename,
        "contentType": f.content_type,
        "status": f.status,
        "documentType": f.document_type,
        "extractor": f.extractor,
        "fields": f.result_json.clone().unwrap_or(json!({})),
        "confidenceByField": confidence,
        "needsHumanReview": needs_review,
        "error": f.error,
        "byteSize": f.byte_size,
        "enquiryId": f.enquiry_id,
    })
}

pub fn any_low_confidence(conf: &Value) -> bool {
    let Some(obj) = conf.as_object() else {
        return true;
    };
    if obj.is_empty() {
        return true;
    }
    obj.values()
        .filter_map(|v| v.as_f64())
        .any(|n| n < LOW_CONFIDENCE)
}

pub async fn load_job_files(
    pool: &PgPool,
    tenant_id: &str,
    job_id: &str,
) -> Result<(JobRow, Vec<FileRow>)> {
    let job = sqlx::query_as::<
        _,
        (
            String,
            String,
            String,
            Option<String>,
            i32,
            i32,
            Option<String>,
            Option<String>,
            Option<String>,
        ),
    >(
        r#"SELECT id, tenant_id, status, filename,
                  COALESCE(file_count, 0), COALESCE(progress_percent, 0),
                  error, created_by, enquiry_id
           FROM doc_extract_jobs WHERE id = $1 AND tenant_id = $2"#,
    )
    .bind(job_id)
    .bind(tenant_id)
    .fetch_optional(pool)
    .await?;
    let Some((
        id,
        tenant_id,
        status,
        filename,
        file_count,
        progress,
        error,
        created_by,
        enquiry_id,
    )) = job
    else {
        bail!("job not found");
    };
    let rows = sqlx::query_as::<
        _,
        (
            String,
            String,
            String,
            Option<String>,
            String,
            String,
            Option<String>,
            Option<String>,
            Option<Value>,
            Option<Value>,
            Option<String>,
            Option<i64>,
            Option<String>,
        ),
    >(
        r#"SELECT id, job_id, filename, content_type, source_path, status,
                  document_type, extractor, result_json, confidence_json, error, byte_size, enquiry_id
           FROM doc_extract_files WHERE job_id = $1 AND tenant_id = $2
           ORDER BY created_at ASC, id ASC"#,
    )
    .bind(job_id)
    .bind(&tenant_id)
    .fetch_all(pool)
    .await?;
    let files = rows
        .into_iter()
        .map(
            |(
                id,
                job_id,
                filename,
                content_type,
                source_path,
                status,
                document_type,
                extractor,
                result_json,
                confidence_json,
                error,
                byte_size,
                enquiry_id,
            )| FileRow {
                id,
                job_id,
                filename,
                content_type,
                source_path,
                status,
                document_type,
                extractor,
                result_json,
                confidence_json,
                error,
                byte_size,
                enquiry_id,
            },
        )
        .collect();
    Ok((
        JobRow {
            id,
            tenant_id,
            status,
            filename,
            file_count,
            progress_percent: progress,
            error,
            created_by,
            enquiry_id,
        },
        files,
    ))
}

/// Run hybrid extract for every pending/failed file on the job.
pub async fn process_job(pool: &PgPool, job_id: &str) -> Result<()> {
    let cfg = ExtractConfig::from_env();
    let llm = llm_client_from_config(&cfg);
    process_job_with(pool, job_id, &cfg, llm.as_ref()).await
}

pub async fn process_job_with(
    pool: &PgPool,
    job_id: &str,
    cfg: &ExtractConfig,
    llm: &dyn LlmClient,
) -> Result<()> {
    let meta: Option<(String, i32)> = sqlx::query_as(
        "SELECT tenant_id, COALESCE(file_count, 0) FROM doc_extract_jobs WHERE id = $1",
    )
    .bind(job_id)
    .fetch_optional(pool)
    .await?;
    let Some((tenant_id, file_count)) = meta else {
        bail!("job not found");
    };

    sqlx::query("UPDATE doc_extract_jobs SET status = 'processing', error = NULL WHERE id = $1")
        .bind(job_id)
        .execute(pool)
        .await?;
    let files: Vec<(String, String, String, Option<String>)> = sqlx::query_as(
        r#"SELECT id, filename, source_path, content_type
           FROM doc_extract_files
           WHERE job_id = $1 AND status IN ('pending', 'queued', 'failed')"#,
    )
    .bind(job_id)
    .fetch_all(pool)
    .await?;

    let total = files.len().max(1);
    let mut done = 0usize;
    let mut any_fail = false;
    let mut any_ok = false;

    for (file_id, filename, source_path, content_type) in files {
        sqlx::query(
            "UPDATE doc_extract_files SET status = 'processing', error = NULL WHERE id = $1",
        )
        .bind(&file_id)
        .execute(pool)
        .await?;
        let bytes = match tokio::fs::read(&source_path).await {
            Ok(b) => b,
            Err(e) => {
                any_fail = true;
                sqlx::query(
                    "UPDATE doc_extract_files SET status = 'failed', extractor = 'failed', error = $2, completed_at = NOW() WHERE id = $1",
                )
                .bind(&file_id)
                .bind(e.to_string())
                .execute(pool)
                .await?;
                done += 1;
                update_progress(pool, job_id, done, total).await?;
                continue;
            }
        };
        let ct = content_type.unwrap_or_default();
        let outcome = extract_bytes_with(cfg, llm, &filename, &bytes, &ct).await;
        if let Some(err) = outcome.error.as_ref() {
            any_fail = true;
            sqlx::query(
                r#"UPDATE doc_extract_files
                   SET status = 'failed', document_type = $2, extractor = $3,
                       result_json = $4, confidence_json = $5, error = $6, completed_at = NOW()
                   WHERE id = $1"#,
            )
            .bind(&file_id)
            .bind(&outcome.document_type)
            .bind(&outcome.extractor)
            .bind(&outcome.result_json)
            .bind(&outcome.confidence_json)
            .bind(err)
            .execute(pool)
            .await?;
        } else {
            any_ok = true;
            sqlx::query(
                r#"UPDATE doc_extract_files
                   SET status = 'needs_review', document_type = $2, extractor = $3,
                       result_json = $4, confidence_json = $5, error = NULL, completed_at = NOW()
                   WHERE id = $1"#,
            )
            .bind(&file_id)
            .bind(&outcome.document_type)
            .bind(&outcome.extractor)
            .bind(&outcome.result_json)
            .bind(&outcome.confidence_json)
            .execute(pool)
            .await?;
        }
        done += 1;
        update_progress(pool, job_id, done, total).await?;
    }

    let status = if any_ok {
        "needs_review"
    } else if any_fail || file_count == 0 {
        "failed"
    } else {
        "needs_review"
    };
    let err = if status == "failed" {
        Some("all files failed to extract")
    } else {
        None
    };
    sqlx::query(
        r#"UPDATE doc_extract_jobs
           SET status = $2, error = $3, progress_percent = 100, completed_at = NOW()
           WHERE id = $1"#,
    )
    .bind(job_id)
    .bind(status)
    .bind(err)
    .execute(pool)
    .await?;
    let _ = tenant_id;
    Ok(())
}

async fn update_progress(pool: &PgPool, job_id: &str, done: usize, total: usize) -> Result<()> {
    let pct = ((done as f64 / total as f64) * 100.0).round() as i32;
    sqlx::query("UPDATE doc_extract_jobs SET progress_percent = $2 WHERE id = $1")
        .bind(job_id)
        .bind(pct.clamp(0, 99))
        .execute(pool)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn low_confidence_any_field_below_threshold() {
        assert!(any_low_confidence(
            &json!({"hsCode": 0.84, "originCountry": 0.99})
        ));
        assert!(!any_low_confidence(
            &json!({"hsCode": 0.85, "originCountry": 1.0})
        ));
        assert!(any_low_confidence(&json!({})));
        assert!(any_low_confidence(&json!("nope")));
    }

    #[test]
    fn file_json_flags_human_review() {
        let f = FileRow {
            id: "dxf_1".into(),
            job_id: "dxj_1".into(),
            filename: "invoice.pdf".into(),
            content_type: Some("application/pdf".into()),
            source_path: "/tmp/x".into(),
            status: "needs_review".into(),
            document_type: Some("invoice_sheet".into()),
            extractor: Some("pdf_text".into()),
            result_json: Some(json!({"hsCode": "1"})),
            confidence_json: Some(json!({"hsCode": 0.4})),
            error: None,
            byte_size: Some(12),
            enquiry_id: None,
        };
        let v = file_json(&f);
        assert_eq!(v["needsHumanReview"], true);
        assert_eq!(v["fields"]["hsCode"], "1");
        assert_eq!(v["confidenceByField"]["hsCode"], 0.4);
    }
}
