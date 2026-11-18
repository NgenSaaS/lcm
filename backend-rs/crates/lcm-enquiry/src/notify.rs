//! E-mail delivery for the CRM `notification_outbox` (enquiry-draft alerts and similar).
//!
//! Rows are written transactionally next to the business change that caused them (outbox
//! pattern). The dispatcher claims pending e-mail rows per tenant inside an RLS-enforced tenant
//! transaction with `FOR UPDATE SKIP LOCKED` (safe with several worker replicas), renders a small
//! HTML-escaped template, sends through a [`Mailer`] and records the result. Transient failures
//! stay `pending` and are retried on the next tick until `max_attempts`, then become `failed`.
//! Permanent failures (rejected address, bad request) become `failed` immediately.

use anyhow::Result;
use async_trait::async_trait;
use serde_json::Value;
use sqlx::{PgPool, Postgres, Transaction};

#[derive(Debug)]
pub enum SendError {
    Transient(String),
    Permanent(String),
}

#[async_trait]
pub trait Mailer: Send + Sync {
    async fn send(&self, to: &str, subject: &str, html: &str) -> Result<(), SendError>;
}

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct DispatchReport {
    pub sent: usize,
    pub retrying: usize,
    pub failed: usize,
}

pub fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

/// Render `(subject, html)` for an outbox row. Payload values are untrusted (they may contain
/// text derived from inbound customer messages) and are always escaped.
pub fn render(template_code: &str, payload: &Value, app_url: Option<&str>) -> (String, String) {
    let s = |k: &str| {
        payload
            .get(k)
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string()
    };
    let title = s("title");
    let body = s("body");
    let subject = match template_code {
        "enquiry_draft_created" if !title.is_empty() => title.clone(),
        "enquiry_draft_created" => "New enquiry draft awaiting review".to_string(),
        _ if !title.is_empty() => title.clone(),
        other => format!("Notification: {other}"),
    };
    let subject: String = subject
        .chars()
        .filter(|c| !c.is_control())
        .take(150)
        .collect();
    let link = match (app_url, payload.get("draftId").and_then(|v| v.as_str())) {
        (Some(base), Some(id)) if !base.is_empty() => format!(
            r#"<p><a href="{}/automation/inbox?draft={}">Open the review inbox</a></p>"#,
            escape(base.trim_end_matches('/')),
            escape(id)
        ),
        _ => String::new(),
    };
    let html = format!(
        "<div style=\"font-family:system-ui,sans-serif;font-size:14px;color:#1f2937\">\
         <h2 style=\"font-size:16px\">{}</h2><p>{}</p>{}\
         <p style=\"color:#6b7280;font-size:12px\">Drafts are never converted to enquiries without \
         review or your auto-approval policy.</p></div>",
        escape(&subject),
        escape(&body).replace('\n', "<br>"),
        link
    );
    (subject, html)
}

/// Tenants with e-mail rows waiting (discovery runs as the worker login, outside RLS).
pub async fn tenants_with_pending_email(pool: &PgPool, max_attempts: i32) -> Result<Vec<String>> {
    Ok(sqlx::query_scalar(
        r#"SELECT DISTINCT tenant_id FROM notification_outbox
           WHERE channel = 'email' AND status = 'pending' AND attempts < $1"#,
    )
    .bind(max_attempts)
    .fetch_all(pool)
    .await?)
}

/// Deliver up to `batch` pending e-mails for one tenant inside its RLS transaction.
pub async fn dispatch_tenant(
    tx: &mut Transaction<'_, Postgres>,
    mailer: &dyn Mailer,
    batch: i64,
    max_attempts: i32,
    app_url: Option<&str>,
) -> Result<DispatchReport> {
    let rows: Vec<(String, String, String, Option<Value>, i32)> = sqlx::query_as(
        r#"SELECT id, template_code, to_address, payload_json, attempts FROM notification_outbox
           WHERE channel = 'email' AND status = 'pending' AND attempts < $1
           ORDER BY created_at
           LIMIT $2
           FOR UPDATE SKIP LOCKED"#,
    )
    .bind(max_attempts)
    .bind(batch)
    .fetch_all(&mut **tx)
    .await?;
    let mut report = DispatchReport::default();
    for (id, template, to, payload, attempts) in rows {
        let (subject, html) = render(&template, &payload.unwrap_or(Value::Null), app_url);
        let (status, error) = match mailer.send(&to, &subject, &html).await {
            Ok(()) => {
                report.sent += 1;
                ("sent", None)
            }
            Err(SendError::Transient(e)) if attempts + 1 < max_attempts => {
                report.retrying += 1;
                ("pending", Some(e))
            }
            Err(SendError::Transient(e)) | Err(SendError::Permanent(e)) => {
                report.failed += 1;
                ("failed", Some(e))
            }
        };
        sqlx::query(
            r#"UPDATE notification_outbox
               SET status = $2, attempts = attempts + 1, last_error = $3,
                   sent_at = CASE WHEN $2 = 'sent' THEN NOW() ELSE sent_at END
               WHERE id = $1"#,
        )
        .bind(&id)
        .bind(status)
        .bind(error.map(|e| e.chars().take(1000).collect::<String>()))
        .execute(&mut **tx)
        .await?;
    }
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn render_escapes_untrusted_payload() {
        let (subj, html) = render(
            "enquiry_draft_created",
            &json!({"title": "New draft\r\nBcc: x@evil", "body": "<script>alert(1)</script>", "draftId": "d\"1"}),
            Some("https://acme.example.com/"),
        );
        assert!(!subj.contains('\n') && !subj.contains('\r'));
        assert!(html.contains("&lt;script&gt;") && !html.contains("<script>"));
        assert!(html.contains("https://acme.example.com/automation/inbox?draft=d&quot;1"));
    }

    #[test]
    fn render_defaults_subject() {
        let (subj, html) = render("enquiry_draft_created", &json!({}), None);
        assert_eq!(subj, "New enquiry draft awaiting review");
        assert!(!html.contains("href"));
    }
}
