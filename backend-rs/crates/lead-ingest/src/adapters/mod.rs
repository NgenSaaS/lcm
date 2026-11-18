//! Channel adapters: provider payload → `NormalizedMessage`.
//!
//! Adapters only parse and normalise. They never trust display names: identity is the normalised
//! address / E.164 number, resolved later against the CRM.

mod email;
mod sms;
mod whatsapp;

pub use email::parse_brevo_inbound;
pub use sms::parse_exotel_sms;
pub use whatsapp::parse_exotel_whatsapp;

use chrono::{DateTime, Utc};
use lcm_enquiry::automation::normalize_identifier;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AttachmentMeta {
    pub filename: Option<String>,
    pub content_type: Option<String>,
    pub size_bytes: Option<i64>,
    /// Provider handle (Brevo DownloadToken, Exotel media URL). Never fetched before validation.
    pub provider_ref: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct NormalizedMessage {
    pub provider: String,
    pub provider_message_id: String,
    pub channel: String,
    /// Normalised receiving identifier (sales member's registered channel).
    pub recipient: String,
    /// Normalised sender address / number.
    pub sender: String,
    pub sender_display_name: Option<String>,
    pub subject: Option<String>,
    pub body_text: String,
    /// Provider thread reference (e-mail In-Reply-To).
    pub thread_id: Option<String>,
    /// Stable key grouping a conversation (root Message-ID for e-mail; channel+pair otherwise).
    pub conversation_key: String,
    pub received_at: DateTime<Utc>,
    pub attachments: Vec<AttachmentMeta>,
    pub raw_payload: Value,
}

impl NormalizedMessage {
    pub fn body_sha256(&self) -> String {
        let norm: String = self
            .body_text
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .to_lowercase();
        hex::encode(Sha256::digest(norm.as_bytes()))
    }

    /// Text handed to the classifier: subject + body, length-capped.
    pub fn classifier_text(&self, max_chars: usize) -> String {
        let mut s = String::new();
        if let Some(sub) = self.subject.as_deref().filter(|s| !s.trim().is_empty()) {
            s.push_str("Subject: ");
            s.push_str(sub.trim());
            s.push('\n');
        }
        s.push_str(&self.body_text);
        s.chars().take(max_chars).collect()
    }
}

pub(crate) fn str_at<'a>(v: &'a Value, keys: &[&str]) -> Option<&'a str> {
    for k in keys {
        let mut cur = v;
        let mut ok = true;
        for part in k.split('.') {
            match cur.get(part) {
                Some(x) => cur = x,
                None => {
                    ok = false;
                    break;
                }
            }
        }
        if ok {
            if let Some(s) = cur.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                return Some(s);
            }
        }
    }
    None
}

pub(crate) fn phone(raw: &str) -> Option<String> {
    normalize_identifier("phone", raw)
}

pub(crate) fn email_addr(raw: &str) -> Option<String> {
    normalize_identifier("email", raw)
}

/// Parse a provider timestamp (unix seconds/millis or RFC 3339); falls back to now.
pub(crate) fn parse_ts(v: Option<&Value>) -> DateTime<Utc> {
    let Some(v) = v else { return Utc::now() };
    if let Some(n) = v
        .as_i64()
        .or_else(|| v.as_str().and_then(|s| s.trim().parse().ok()))
    {
        let secs = if n > 10_000_000_000 { n / 1000 } else { n };
        if let Some(t) = DateTime::from_timestamp(secs, 0) {
            return t;
        }
    }
    if let Some(s) = v.as_str() {
        if let Ok(t) = DateTime::parse_from_rfc3339(s.trim()) {
            return t.with_timezone(&Utc);
        }
        if let Ok(t) = DateTime::parse_from_rfc2822(s.trim()) {
            return t.with_timezone(&Utc);
        }
        if let Ok(t) = chrono::NaiveDateTime::parse_from_str(s.trim(), "%Y-%m-%d %H:%M:%S") {
            return t.and_utc();
        }
    }
    Utc::now()
}

/// Remove HTML tags/entities crudely (only used when no plain-text part exists).
pub(crate) fn strip_html(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut in_tag = false;
    for c in s.chars() {
        match c {
            '<' => in_tag = true,
            '>' => {
                in_tag = false;
                out.push(' ');
            }
            _ if !in_tag => out.push(c),
            _ => {}
        }
    }
    out.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
}
