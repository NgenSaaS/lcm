//! Brevo transactional e-mail for staff-initiated sends (documents, invites).
//!
//! Each workspace normally sends through its own Brevo account (`brevo_settings`, API key
//! encrypted at rest with `SETTINGS_ENCRYPTION_KEY`). System mail such as invites falls back to
//! the platform account (`BREVO_API_KEY`) when the workspace has none. The sender address is always
//! the configured one — callers cannot choose an arbitrary From address.

use anyhow::{anyhow, Result};
use serde_json::{json, Value};
use sqlx::{Postgres, Transaction};
use std::time::Duration;

/// Hard limits applied to every outgoing message.
pub const MAX_RECIPIENTS: usize = 50;
pub const MAX_ATTACHMENT_BYTES: usize = 15 * 1024 * 1024;

#[derive(Debug, Clone)]
pub struct Mailer {
    pub api_key: String,
    pub sender_email: String,
    pub sender_name: Option<String>,
    pub reply_to: Option<String>,
    /// "workspace" or "platform" — reported back so the UI can explain where mail came from.
    pub source: &'static str,
}

#[derive(Debug)]
pub enum SendError {
    /// Nothing configured to send with.
    NotConfigured(String),
    /// Request rejected before sending (bad recipients, too large…).
    Invalid(String),
    /// Brevo refused or failed; message is safe to show (no secrets).
    Provider { status: u16, detail: String },
}

impl SendError {
    pub fn status(&self) -> axum::http::StatusCode {
        use axum::http::StatusCode;
        match self {
            SendError::NotConfigured(_) => StatusCode::FAILED_DEPENDENCY,
            SendError::Invalid(_) => StatusCode::BAD_REQUEST,
            SendError::Provider { status, .. } if *status == 401 || *status == 403 => {
                StatusCode::FAILED_DEPENDENCY
            }
            SendError::Provider { .. } => StatusCode::BAD_GATEWAY,
        }
    }
    pub fn detail(&self) -> String {
        match self {
            SendError::NotConfigured(s) | SendError::Invalid(s) => s.clone(),
            SendError::Provider { status, detail } if *status == 401 || *status == 403 => {
                format!("Brevo rejected the API key ({status}). Check Settings → Brevo. {detail}")
            }
            SendError::Provider { status, detail } => format!("Brevo error {status}: {detail}"),
        }
    }
}

fn non_empty(v: Option<String>) -> Option<String> {
    v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

/// Workspace Brevo account, if fully configured (key + sender).
pub async fn workspace_mailer(tx: &mut Transaction<'_, Postgres>) -> Result<Option<Mailer>> {
    let row: Option<(
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
    )> = sqlx::query_as(
        r#"SELECT api_key, sender_email, sender_name, organization_name, reply_to_email
               FROM brevo_settings WHERE tenant_id = current_setting('app.tenant_id', true)"#,
    )
    .fetch_optional(&mut **tx)
    .await?;
    let Some((key, sender, name, org, reply)) = row else {
        return Ok(None);
    };
    let (Some(key), Some(sender)) = (non_empty(key), non_empty(sender)) else {
        return Ok(None);
    };
    let api_key = lcm_auth::decrypt_secret(&key)
        .map_err(|e| anyhow!("stored Brevo key cannot be read: {e}"))?;
    Ok(Some(Mailer {
        api_key,
        sender_email: sender,
        sender_name: non_empty(name).or(non_empty(org)),
        reply_to: non_empty(reply),
        source: "workspace",
    }))
}

/// Platform Brevo account from the environment.
pub fn platform_mailer() -> Option<Mailer> {
    let key = non_empty(std::env::var("BREVO_API_KEY").ok())?;
    Some(Mailer {
        api_key: key,
        sender_email: non_empty(std::env::var("BREVO_SENDER_EMAIL").ok())
            .unwrap_or_else(|| "noreply@logisticscrm.app".into()),
        sender_name: Some(
            non_empty(std::env::var("BREVO_SENDER_NAME").ok())
                .unwrap_or_else(|| "Logistics CRM".into()),
        ),
        reply_to: None,
        source: "platform",
    })
}

pub fn valid_email(s: &str) -> bool {
    let s = s.trim();
    let Some((local, domain)) = s.split_once('@') else {
        return false;
    };
    !local.is_empty()
        && domain.contains('.')
        && !domain.starts_with('.')
        && !domain.ends_with('.')
        && s.len() <= 254
        && !s
            .chars()
            .any(|c| c.is_whitespace() || c == ',' || c == ';' || c == '<' || c == '>')
}

/// Keep only the fields we allow from a client-built Brevo payload, and force the configured
/// sender. Returns the sanitized payload or a user-facing error.
pub fn sanitize_payload(payload: &Value, mailer: &Mailer) -> Result<Value, SendError> {
    let to: Vec<Value> = payload
        .get("to")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let mut recipients = Vec::new();
    for r in &to {
        let email = r.get("email").and_then(|v| v.as_str()).unwrap_or("").trim();
        if !valid_email(email) {
            return Err(SendError::Invalid(format!(
                "Invalid recipient address: {email}"
            )));
        }
        let mut o = json!({"email": email});
        if let Some(n) = r
            .get("name")
            .and_then(|v| v.as_str())
            .filter(|n| !n.trim().is_empty())
        {
            o["name"] = json!(n.trim());
        }
        recipients.push(o);
    }
    let cc_count = ["cc", "bcc"]
        .iter()
        .filter_map(|k| payload.get(*k).and_then(|v| v.as_array()))
        .map(|a| a.len())
        .sum::<usize>();
    if recipients.is_empty() {
        return Err(SendError::Invalid("Add at least one recipient".into()));
    }
    if recipients.len() + cc_count > MAX_RECIPIENTS {
        return Err(SendError::Invalid(format!(
            "Too many recipients (max {MAX_RECIPIENTS})"
        )));
    }
    let subject = payload
        .get("subject")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .replace(['\r', '\n'], " ");
    if subject.trim().is_empty() {
        return Err(SendError::Invalid("Subject is required".into()));
    }
    let html = payload
        .get("htmlContent")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if html.trim().is_empty() {
        return Err(SendError::Invalid("Message body is required".into()));
    }
    let mut out = json!({
        "sender": sender_json(mailer),
        "to": recipients,
        "subject": subject.chars().take(300).collect::<String>(),
        "htmlContent": html,
    });
    for k in ["cc", "bcc"] {
        if let Some(list) = payload.get(k).and_then(|v| v.as_array()) {
            let mut clean = Vec::new();
            for r in list {
                let email = r.get("email").and_then(|v| v.as_str()).unwrap_or("").trim();
                if !valid_email(email) {
                    return Err(SendError::Invalid(format!("Invalid {k} address: {email}")));
                }
                clean.push(json!({"email": email}));
            }
            if !clean.is_empty() {
                out[k] = json!(clean);
            }
        }
    }
    let reply = payload
        .pointer("/replyTo/email")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| valid_email(s))
        .map(str::to_string)
        .or_else(|| mailer.reply_to.clone());
    if let Some(r) = reply {
        out["replyTo"] = json!({"email": r});
    }
    if let Some(att) = payload.get("attachment").and_then(|v| v.as_array()) {
        let mut total = 0usize;
        let mut clean = Vec::new();
        for a in att {
            let name = a
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("attachment");
            let content = a.get("content").and_then(|v| v.as_str()).unwrap_or("");
            if content.is_empty() {
                continue;
            }
            total += content.len() * 3 / 4;
            clean.push(json!({"name": safe_filename(name), "content": content}));
        }
        if total > MAX_ATTACHMENT_BYTES {
            return Err(SendError::Invalid(
                "Attachments are too large (max 15 MB)".into(),
            ));
        }
        if !clean.is_empty() {
            out["attachment"] = json!(clean);
        }
    }
    Ok(out)
}

fn sender_json(m: &Mailer) -> Value {
    match &m.sender_name {
        Some(n) => json!({"email": m.sender_email, "name": n}),
        None => json!({"email": m.sender_email}),
    }
}

pub fn safe_filename(name: &str) -> String {
    let s: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ' ') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let s = s.trim().trim_start_matches('.').to_string();
    if s.is_empty() {
        "attachment".into()
    } else {
        s.chars().take(120).collect()
    }
}

/// Build a simple message from parts (server-composed mail such as invites).
pub fn message(mailer: &Mailer, to: &str, subject: &str, html: &str) -> Value {
    let mut v = json!({
        "sender": sender_json(mailer),
        "to": [{"email": to}],
        "subject": subject,
        "htmlContent": html,
    });
    if let Some(r) = &mailer.reply_to {
        v["replyTo"] = json!({"email": r});
    }
    v
}

/// POST to Brevo. Returns Brevo's JSON (contains `messageId`).
pub async fn send(mailer: &Mailer, body: &Value) -> Result<Value, SendError> {
    let base =
        std::env::var("BREVO_API_BASE_URL").unwrap_or_else(|_| "https://api.brevo.com".into());
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| SendError::Provider {
            status: 0,
            detail: e.to_string(),
        })?;
    let res = client
        .post(format!("{}/v3/smtp/email", base.trim_end_matches('/')))
        .header("api-key", &mailer.api_key)
        .header("accept", "application/json")
        .json(body)
        .send()
        .await
        .map_err(|e| SendError::Provider {
            status: 0,
            detail: format!("could not reach Brevo: {}", e.without_url()),
        })?;
    let status = res.status().as_u16();
    let text = res.text().await.unwrap_or_default();
    if (200..300).contains(&status) {
        return Ok(serde_json::from_str(&text).unwrap_or_else(|_| json!({})));
    }
    let detail = serde_json::from_str::<Value>(&text)
        .ok()
        .and_then(|v| {
            v.get("message")
                .and_then(|m| m.as_str())
                .map(str::to_string)
        })
        .unwrap_or_else(|| text.chars().take(300).collect());
    Err(SendError::Provider { status, detail })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn m() -> Mailer {
        Mailer {
            api_key: "k".into(),
            sender_email: "sales@acme.test".into(),
            sender_name: Some("Acme".into()),
            reply_to: Some("ops@acme.test".into()),
            source: "workspace",
        }
    }

    #[test]
    fn sender_is_forced_and_fields_whitelisted() {
        let p = json!({
            "sender": {"email": "ceo@bank.test"},
            "to": [{"email": "a@b.test"}],
            "subject": "Hi\r\nBcc: x@evil.test",
            "htmlContent": "<p>x</p>",
            "headers": {"X-Evil": "1"},
            "templateId": 5
        });
        let out = sanitize_payload(&p, &m()).unwrap();
        assert_eq!(out["sender"]["email"], "sales@acme.test");
        assert!(out.get("headers").is_none() && out.get("templateId").is_none());
        assert!(!out["subject"].as_str().unwrap().contains('\n'));
        assert_eq!(out["replyTo"]["email"], "ops@acme.test");
    }

    #[test]
    fn rejects_bad_input() {
        let base = json!({"to": [{"email": "a@b.test"}], "subject": "s", "htmlContent": "x"});
        assert!(
            sanitize_payload(&json!({"to": [], "subject": "s", "htmlContent": "x"}), &m()).is_err()
        );
        let mut bad = base.clone();
        bad["to"] = json!([{"email": "not-an-address"}]);
        assert!(sanitize_payload(&bad, &m()).is_err());
        let mut many = base.clone();
        many["to"] = json!((0..51)
            .map(|i| json!({"email": format!("u{i}@x.test")}))
            .collect::<Vec<_>>());
        assert!(sanitize_payload(&many, &m()).is_err());
        let mut nosubj = base.clone();
        nosubj["subject"] = json!(" ");
        assert!(sanitize_payload(&nosubj, &m()).is_err());
        assert!(sanitize_payload(&base, &m()).is_ok());
    }

    #[test]
    fn filenames_are_sanitized() {
        assert_eq!(safe_filename("../../etc/passwd"), "_.._etc_passwd");
        assert_eq!(safe_filename("Invoice 12.pdf"), "Invoice 12.pdf");
        assert_eq!(safe_filename(""), "attachment");
    }

    #[test]
    fn email_validation() {
        assert!(valid_email("a.b@c.co"));
        assert!(!valid_email("a@b"));
        assert!(!valid_email("a b@c.co"));
        assert!(!valid_email("a@b.co,c@d.co"));
    }
}
