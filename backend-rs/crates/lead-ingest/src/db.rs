//! Persistence for the `lead_ingest` schema. All SQL is schema-qualified (works through PgBouncer
//! transaction pooling, where per-session `search_path` cannot be relied on).

use crate::adapters::{AttachmentMeta, NormalizedMessage};
use crate::attachments;
use anyhow::{Context, Result};
use chrono::{DateTime, Utc};
use serde_json::{json, Value};
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use sqlx::{PgPool, Postgres, Transaction};
use std::str::FromStr;
use std::time::Duration;

pub fn new_id(prefix: &str) -> String {
    format!("{prefix}_{}", uuid::Uuid::new_v4().simple())
}

pub async fn connect(url: &str, max: u32) -> Result<PgPool> {
    let opts = PgConnectOptions::from_str(url)
        .context("parse LEAD_INGEST_DATABASE_URL")?
        .statement_cache_capacity(0);
    PgPoolOptions::new()
        .max_connections(max)
        .acquire_timeout(Duration::from_secs(10))
        .connect_with(opts)
        .await
        .context("connect lead-ingest database")
}

/// Apply the service's own migrations. `_sqlx_migrations` lives in the `lead_ingest` schema so it
/// never collides with the CRM's migration history in the same database.
pub async fn migrate(direct_url: &str) -> Result<()> {
    // One connection, serialised by an advisory lock: several replicas may start at once and
    // `CREATE SCHEMA IF NOT EXISTS` is not race-free on its own.
    let opts = PgConnectOptions::from_str(direct_url)?.options([("search_path", "lead_ingest")]);
    let pool = PgPoolOptions::new()
        .max_connections(1)
        .connect_with(opts)
        .await
        .context("connect for lead-ingest migrations")?;
    let mut conn = pool.acquire().await?;
    sqlx::query("SELECT pg_advisory_lock(hashtext('lead_ingest.migrate'))")
        .execute(&mut *conn)
        .await?;
    let result = async {
        sqlx::query("CREATE SCHEMA IF NOT EXISTS lead_ingest")
            .execute(&mut *conn)
            .await?;
        sqlx::migrate!("./migrations")
            .run(&mut *conn)
            .await
            .context("lead-ingest migrate")
    }
    .await;
    let _ = sqlx::query("SELECT pg_advisory_unlock(hashtext('lead_ingest.migrate'))")
        .execute(&mut *conn)
        .await;
    result?;
    Ok(())
}

// ── Ingest (webhook fast path) ───────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, PartialEq)]
pub struct StoreOutcome {
    pub message_id: String,
    pub duplicate: bool,
}

/// Store a normalised message, its attachment metadata and its processing job in ONE transaction
/// (transactional outbox: a stored message always has a job). Idempotent on
/// `(provider, provider_message_id)` — provider retries return the existing message.
pub async fn store_message(
    pool: &PgPool,
    m: &NormalizedMessage,
    max_attempts: i32,
    clamav_configured: bool,
) -> Result<StoreOutcome> {
    let mut tx = pool.begin().await?;
    let id = new_id("lim");
    let inserted: Option<String> = sqlx::query_scalar(
        r#"INSERT INTO lead_ingest.inbound_messages
             (id, provider, provider_message_id, channel, recipient, sender, sender_display_name,
              subject, body_text, body_sha256, thread_id, conversation_key, received_at, raw_payload)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
           ON CONFLICT (provider, provider_message_id) DO NOTHING
           RETURNING id"#,
    )
    .bind(&id)
    .bind(&m.provider)
    .bind(&m.provider_message_id)
    .bind(&m.channel)
    .bind(&m.recipient)
    .bind(&m.sender)
    .bind(&m.sender_display_name)
    .bind(&m.subject)
    .bind(&m.body_text)
    .bind(m.body_sha256())
    .bind(&m.thread_id)
    .bind(&m.conversation_key)
    .bind(m.received_at)
    .bind(&m.raw_payload)
    .fetch_optional(&mut *tx)
    .await
    .context("insert inbound message")?;

    let Some(message_id) = inserted else {
        tx.rollback().await?;
        let existing: String = sqlx::query_scalar(
            "SELECT id FROM lead_ingest.inbound_messages WHERE provider = $1 AND provider_message_id = $2",
        )
        .bind(&m.provider)
        .bind(&m.provider_message_id)
        .fetch_one(pool)
        .await?;
        return Ok(StoreOutcome {
            message_id: existing,
            duplicate: true,
        });
    };

    for a in &m.attachments {
        insert_attachment(&mut tx, &message_id, a, clamav_configured).await?;
    }
    sqlx::query(
        r#"INSERT INTO lead_ingest.message_processing_jobs (id, message_id, max_attempts)
           VALUES ($1, $2, $3)"#,
    )
    .bind(new_id("job"))
    .bind(&message_id)
    .bind(max_attempts)
    .execute(&mut *tx)
    .await
    .context("insert job")?;
    audit_tx(
        &mut tx,
        &message_id,
        None,
        "received",
        json!({"channel": m.channel, "provider": m.provider, "attachments": m.attachments.len()}),
    )
    .await?;
    tx.commit().await?;
    Ok(StoreOutcome {
        message_id,
        duplicate: false,
    })
}

async fn insert_attachment(
    tx: &mut Transaction<'_, Postgres>,
    message_id: &str,
    a: &AttachmentMeta,
    clamav_configured: bool,
) -> Result<()> {
    sqlx::query(
        r#"INSERT INTO lead_ingest.message_attachments
             (id, message_id, filename, content_type, size_bytes, provider_ref, scan_status)
           VALUES ($1,$2,$3,$4,$5,$6,$7)"#,
    )
    .bind(new_id("att"))
    .bind(message_id)
    .bind(&a.filename)
    .bind(&a.content_type)
    .bind(a.size_bytes)
    .bind(&a.provider_ref)
    .bind(attachments::assess(a, clamav_configured))
    .execute(&mut **tx)
    .await?;
    Ok(())
}

// ── Job queue ────────────────────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone)]
pub struct ClaimedJob {
    pub job_id: String,
    pub message_id: String,
    pub attempts: i32,
    pub max_attempts: i32,
}

/// Claim due jobs with a lease. Expired leases (crashed worker) are reclaimed automatically.
pub async fn claim_jobs(
    pool: &PgPool,
    worker: &str,
    lease_secs: i64,
    limit: i64,
) -> Result<Vec<ClaimedJob>> {
    let rows: Vec<(String, String, i32, i32)> = sqlx::query_as(
        r#"UPDATE lead_ingest.message_processing_jobs j
           SET status = 'running', attempts = j.attempts + 1, locked_by = $1,
               locked_until = NOW() + make_interval(secs => $2::double precision), updated_at = NOW()
           WHERE j.id IN (
               SELECT id FROM lead_ingest.message_processing_jobs
               WHERE (status = 'queued' AND next_attempt_at <= NOW())
                  OR (status = 'running' AND locked_until < NOW())
               ORDER BY next_attempt_at
               FOR UPDATE SKIP LOCKED
               LIMIT $3)
           RETURNING j.id, j.message_id, j.attempts, j.max_attempts"#,
    )
    .bind(worker)
    .bind(lease_secs as f64)
    .bind(limit)
    .fetch_all(pool)
    .await
    .context("claim jobs")?;
    Ok(rows
        .into_iter()
        .map(|(job_id, message_id, attempts, max_attempts)| ClaimedJob {
            job_id,
            message_id,
            attempts,
            max_attempts,
        })
        .collect())
}

pub async fn complete_job(pool: &PgPool, job_id: &str) -> Result<()> {
    sqlx::query(
        r#"UPDATE lead_ingest.message_processing_jobs
           SET status = 'done', locked_until = NULL, last_error = NULL, updated_at = NOW()
           WHERE id = $1"#,
    )
    .bind(job_id)
    .execute(pool)
    .await?;
    Ok(())
}

/// Exponential backoff: 30 s, 60 s, 2 min, … capped at 1 h.
pub fn backoff_secs(attempts: i32) -> i64 {
    let exp = (attempts.max(1) - 1).min(7) as u32;
    (30i64 * 2i64.pow(exp)).min(3600)
}

pub async fn retry_job(pool: &PgPool, job: &ClaimedJob, error: &str) -> Result<()> {
    sqlx::query(
        r#"UPDATE lead_ingest.message_processing_jobs
           SET status = 'queued', locked_until = NULL, last_error = $2,
               next_attempt_at = NOW() + make_interval(secs => $3::double precision), updated_at = NOW()
           WHERE id = $1"#,
    )
    .bind(&job.job_id)
    .bind(truncate(error, 2000))
    .bind(backoff_secs(job.attempts) as f64)
    .execute(pool)
    .await?;
    Ok(())
}

/// Move a job to the dead-letter queue and mark its message FAILED.
pub async fn dead_letter(pool: &PgPool, job: &ClaimedJob, error: &str) -> Result<()> {
    let mut tx = pool.begin().await?;
    sqlx::query(
        r#"UPDATE lead_ingest.message_processing_jobs
           SET status = 'dead', locked_until = NULL, last_error = $2, updated_at = NOW() WHERE id = $1"#,
    )
    .bind(&job.job_id)
    .bind(truncate(error, 2000))
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        r#"INSERT INTO lead_ingest.failed_processing_jobs (id, job_id, message_id, attempts, error)
           VALUES ($1,$2,$3,$4,$5)"#,
    )
    .bind(new_id("dlq"))
    .bind(&job.job_id)
    .bind(&job.message_id)
    .bind(job.attempts)
    .bind(truncate(error, 4000))
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        r#"UPDATE lead_ingest.inbound_messages SET status = 'FAILED', status_reason = $2, updated_at = NOW()
           WHERE id = $1"#,
    )
    .bind(&job.message_id)
    .bind(truncate(error, 500))
    .execute(&mut *tx)
    .await?;
    audit_tx(
        &mut tx,
        &job.message_id,
        None,
        "dead_lettered",
        json!({"error": truncate(error, 500), "attempts": job.attempts}),
    )
    .await?;
    tx.commit().await?;
    Ok(())
}

/// Requeue a dead-lettered job (admin action). Returns false when not found / already requeued.
pub async fn requeue_failed(pool: &PgPool, dlq_id: &str, by: &str) -> Result<bool> {
    let mut tx = pool.begin().await?;
    let row: Option<(String, String)> = sqlx::query_as(
        r#"UPDATE lead_ingest.failed_processing_jobs SET requeued_at = NOW(), requeued_by = $2
           WHERE id = $1 AND requeued_at IS NULL RETURNING job_id, message_id"#,
    )
    .bind(dlq_id)
    .bind(by)
    .fetch_optional(&mut *tx)
    .await?;
    let Some((job_id, message_id)) = row else {
        return Ok(false);
    };
    sqlx::query(
        r#"UPDATE lead_ingest.message_processing_jobs
           SET status = 'queued', attempts = 0, next_attempt_at = NOW(), last_error = NULL, updated_at = NOW()
           WHERE id = $1"#,
    )
    .bind(&job_id)
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        "UPDATE lead_ingest.inbound_messages SET status = 'RECEIVED', status_reason = NULL, updated_at = NOW() WHERE id = $1",
    )
    .bind(&message_id)
    .execute(&mut *tx)
    .await?;
    audit_tx(&mut tx, &message_id, None, "requeued", json!({"by": by})).await?;
    tx.commit().await?;
    Ok(true)
}

// ── Message state ────────────────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone)]
pub struct StoredMessage {
    pub id: String,
    pub status: String,
    pub msg: NormalizedMessage,
}

type MsgRow = (
    String,
    String,
    String,
    String,
    String,
    String,
    String,
    Option<String>,
    Option<String>,
    String,
    Option<String>,
    String,
    DateTime<Utc>,
    Option<Value>,
);

pub async fn load_message(pool: &PgPool, id: &str) -> Result<Option<StoredMessage>> {
    let r: Option<MsgRow> = sqlx::query_as(
        r#"SELECT id, status, provider, provider_message_id, channel, recipient, sender,
                  sender_display_name, subject, body_text, thread_id, conversation_key, received_at, raw_payload
           FROM lead_ingest.inbound_messages WHERE id = $1"#,
    )
    .bind(id)
    .fetch_optional(pool)
    .await?;
    Ok(r.map(|r| StoredMessage {
        id: r.0,
        status: r.1,
        msg: NormalizedMessage {
            provider: r.2,
            provider_message_id: r.3,
            channel: r.4,
            recipient: r.5,
            sender: r.6,
            sender_display_name: r.7,
            subject: r.8,
            body_text: r.9,
            thread_id: r.10,
            conversation_key: r.11,
            received_at: r.12,
            attachments: vec![],
            raw_payload: r.13.unwrap_or(Value::Null),
        },
    }))
}

#[derive(Debug, Default, Clone)]
pub struct MessageUpdate<'a> {
    pub status: &'a str,
    pub reason: Option<&'a str>,
    pub tenant_id: Option<&'a str>,
    pub branch_id: Option<&'a str>,
    pub sales_user_id: Option<&'a str>,
    pub sales_channel_id: Option<&'a str>,
    pub client_id: Option<&'a str>,
    pub contact_identifier_id: Option<&'a str>,
    pub classification: Option<&'a str>,
    pub crm_draft_id: Option<&'a str>,
    pub crm_enquiry_id: Option<&'a str>,
}

pub async fn update_message(pool: &PgPool, id: &str, u: &MessageUpdate<'_>) -> Result<()> {
    sqlx::query(
        r#"UPDATE lead_ingest.inbound_messages SET
             status = $2, status_reason = $3,
             tenant_id = COALESCE($4, tenant_id), branch_id = COALESCE($5, branch_id),
             sales_user_id = COALESCE($6, sales_user_id), sales_channel_id = COALESCE($7, sales_channel_id),
             client_id = COALESCE($8, client_id), contact_identifier_id = COALESCE($9, contact_identifier_id),
             classification = COALESCE($10, classification), crm_draft_id = COALESCE($11, crm_draft_id),
             crm_enquiry_id = COALESCE($12, crm_enquiry_id), updated_at = NOW()
           WHERE id = $1"#,
    )
    .bind(id)
    .bind(u.status)
    .bind(u.reason)
    .bind(u.tenant_id)
    .bind(u.branch_id)
    .bind(u.sales_user_id)
    .bind(u.sales_channel_id)
    .bind(u.client_id)
    .bind(u.contact_identifier_id)
    .bind(u.classification)
    .bind(u.crm_draft_id)
    .bind(u.crm_enquiry_id)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn record_classification(
    pool: &PgPool,
    message_id: &str,
    o: &crate::llm::LlmOutput,
) -> Result<()> {
    sqlx::query(
        r#"INSERT INTO lead_ingest.message_classifications
             (id, message_id, llm_provider, model, prompt_version, classification, confidence, rationale,
              injection_suspected, latency_ms, input_tokens, output_tokens)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)"#,
    )
    .bind(new_id("cls"))
    .bind(message_id)
    .bind(&o.provider)
    .bind(&o.model)
    .bind(crate::llm::PROMPT_VERSION)
    .bind(&o.classification)
    .bind(o.confidence)
    .bind(&o.rationale)
    .bind(o.injection_suspected)
    .bind(o.latency_ms)
    .bind(o.input_tokens)
    .bind(o.output_tokens)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn record_extraction(
    pool: &PgPool,
    message_id: &str,
    extracted: &Value,
    field_confidence: &Value,
    ungrounded: &[String],
    missing: &[String],
    refs: &[String],
) -> Result<()> {
    sqlx::query(
        r#"INSERT INTO lead_ingest.extracted_enquiry_data
             (id, message_id, extracted, field_confidence, ungrounded_fields, missing_fields, referenced_refs)
           VALUES ($1,$2,$3,$4,$5,$6,$7)"#,
    )
    .bind(new_id("ext"))
    .bind(message_id)
    .bind(extracted)
    .bind(field_confidence)
    .bind(ungrounded)
    .bind(missing)
    .bind(refs)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn record_duplicate(
    pool: &PgPool,
    message_id: &str,
    tenant_id: Option<&str>,
    client_id: Option<&str>,
    method: &str,
    fingerprint: Option<&str>,
    matched_message_id: Option<&str>,
    matched_draft_id: Option<&str>,
    score: f64,
) -> Result<()> {
    sqlx::query(
        r#"INSERT INTO lead_ingest.duplicate_detection_records
             (id, message_id, tenant_id, client_id, method, fingerprint, matched_message_id, matched_draft_id, score)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)"#,
    )
    .bind(new_id("dup"))
    .bind(message_id)
    .bind(tenant_id)
    .bind(client_id)
    .bind(method)
    .bind(fingerprint)
    .bind(matched_message_id)
    .bind(matched_draft_id)
    .bind(score)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn log_notification(
    pool: &PgPool,
    message_id: &str,
    tenant_id: Option<&str>,
    target: Option<&str>,
    kind: &str,
    status: &str,
    detail: Value,
) -> Result<()> {
    sqlx::query(
        r#"INSERT INTO lead_ingest.notification_logs (id, message_id, tenant_id, target, kind, status, detail)
           VALUES ($1,$2,$3,$4,$5,$6,$7)"#,
    )
    .bind(new_id("nlog"))
    .bind(message_id)
    .bind(tenant_id)
    .bind(target)
    .bind(kind)
    .bind(status)
    .bind(detail)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn audit(
    pool: &PgPool,
    message_id: &str,
    tenant_id: Option<&str>,
    action: &str,
    detail: Value,
) -> Result<()> {
    sqlx::query(
        r#"INSERT INTO lead_ingest.audit_logs (id, message_id, tenant_id, action, detail) VALUES ($1,$2,$3,$4,$5)"#,
    )
    .bind(new_id("aud"))
    .bind(message_id)
    .bind(tenant_id)
    .bind(action)
    .bind(detail)
    .execute(pool)
    .await?;
    Ok(())
}

async fn audit_tx(
    tx: &mut Transaction<'_, Postgres>,
    message_id: &str,
    tenant_id: Option<&str>,
    action: &str,
    detail: Value,
) -> Result<()> {
    sqlx::query(
        r#"INSERT INTO lead_ingest.audit_logs (id, message_id, tenant_id, action, detail) VALUES ($1,$2,$3,$4,$5)"#,
    )
    .bind(new_id("aud"))
    .bind(message_id)
    .bind(tenant_id)
    .bind(action)
    .bind(detail)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

// ── Duplicate / conversation lookups ─────────────────────────────────────────────────────────────

/// Earlier message from the same sender with the same normalised body (e.g. one RFQ sent to
/// several sales members) that already produced a draft.
pub async fn find_same_body(
    pool: &PgPool,
    m: &NormalizedMessage,
    exclude_id: &str,
    hours: i32,
) -> Result<Option<(String, String)>> {
    Ok(sqlx::query_as(
        r#"SELECT id, crm_draft_id FROM lead_ingest.inbound_messages
           WHERE sender = $1 AND body_sha256 = $2 AND id <> $3 AND crm_draft_id IS NOT NULL
             AND received_at > $4 - make_interval(hours => $5::int)
           ORDER BY received_at ASC LIMIT 1"#,
    )
    .bind(&m.sender)
    .bind(m.body_sha256())
    .bind(exclude_id)
    .bind(m.received_at)
    .bind(hours)
    .fetch_optional(pool)
    .await?)
}

/// Earlier messages in the same conversation that were linked to a draft or an enquiry.
pub async fn find_conversation_links(
    pool: &PgPool,
    conversation_key: &str,
    exclude_id: &str,
    tenant_id: &str,
) -> Result<(Option<String>, Option<String>)> {
    let row: Option<(Option<String>, Option<String>)> = sqlx::query_as(
        r#"SELECT
             (SELECT crm_draft_id FROM lead_ingest.inbound_messages
              WHERE conversation_key = $1 AND id <> $2 AND tenant_id = $3 AND crm_draft_id IS NOT NULL
              ORDER BY received_at DESC LIMIT 1),
             (SELECT crm_enquiry_id FROM lead_ingest.inbound_messages
              WHERE conversation_key = $1 AND id <> $2 AND tenant_id = $3 AND crm_enquiry_id IS NOT NULL
              ORDER BY received_at DESC LIMIT 1)"#,
    )
    .bind(conversation_key)
    .bind(exclude_id)
    .bind(tenant_id)
    .fetch_optional(pool)
    .await?;
    Ok(row.unwrap_or((None, None)))
}

/// Delete processed messages older than the retention window (PII minimisation).
pub async fn purge_older_than(pool: &PgPool, days: i32) -> Result<u64> {
    let r = sqlx::query(
        r#"DELETE FROM lead_ingest.inbound_messages m
           WHERE m.received_at < NOW() - make_interval(days => $1::int)
             AND NOT EXISTS (SELECT 1 FROM lead_ingest.message_processing_jobs j
                             WHERE j.message_id = m.id AND j.status IN ('queued', 'running'))"#,
    )
    .bind(days)
    .execute(pool)
    .await?;
    Ok(r.rows_affected())
}

pub fn truncate(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

#[cfg(test)]
mod tests {
    use super::backoff_secs;

    #[test]
    fn backoff_is_exponential_and_capped() {
        assert_eq!(backoff_secs(1), 30);
        assert_eq!(backoff_secs(2), 60);
        assert_eq!(backoff_secs(4), 240);
        assert_eq!(backoff_secs(20), 3600);
    }
}
