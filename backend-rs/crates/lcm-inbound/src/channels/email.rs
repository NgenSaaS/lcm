//! Brevo inbound email parsing + signature/history cleansing.

use crate::channels::{first_item, json_str};
use crate::schema::{InboundChannelMessage, SourceChannel};
use once_cell::sync::Lazy;
use regex::Regex;
use serde_json::Value;

static RE_FROM_ANGLE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r#"(?i)^(?:([^<]*?)\s*)?<([^>]+)>|([^\s<>]+@[^\s<>]+)$"#).unwrap());

static RE_SIG_SPLIT: Lazy<Regex> = Lazy::new(|| {
    Regex::new(
        r"(?im)^(?:--\s*$|__+\s*$|Sent from my (?:iPhone|Android|Galaxy|Mobile)|Get Outlook for|Thanks(?:\s+and\s+regards)?[,\s]*$|Best regards[,\s]*$|Kind regards[,\s]*$|Regards[,\s]*$|Warm regards[,\s]*$)",
    )
    .unwrap()
});

static RE_HISTORY: Lazy<Regex> = Lazy::new(|| {
    Regex::new(
        r"(?im)^(?:On .+ wrote:|From:\s*.+$|Sent:\s*.+$|To:\s*.+$|Subject:\s*.+$|[-]+\s*Original Message\s*[-]+|_{5,}|Begin forwarded message:)",
    )
    .unwrap()
});

// rust-regex has no backreferences — match script/style close tags explicitly.
static RE_SCRIPT_STYLE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"(?is)<script[^>]*>.*?</script>|<style[^>]*>.*?</style>").unwrap());
static RE_HTML_TAGS: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?is)<[^>]+>").unwrap());
static RE_COLLAPSE_WS: Lazy<Regex> = Lazy::new(|| Regex::new(r"[ \t\f\v]+").unwrap());

/// Strip email signature blocks and quoted reply history.
pub fn cleanse_email_body(raw: &str) -> String {
    let normalized = raw.replace("\r\n", "\n").replace('\r', "\n");
    let mut lines: Vec<&str> = normalized.lines().collect();
    // Cut at first history header (keep content before reply chain).
    if let Some(idx) = lines.iter().position(|l| RE_HISTORY.is_match(l.trim())) {
        // Avoid cutting too early if "From:" appears in a form field — require mid/late body.
        if idx > 2 {
            lines.truncate(idx);
        }
    }
    let joined = lines.join("\n");
    // Cut signature from the bottom half preferentially.
    let half = joined.len() / 2;
    if let Some(m) = RE_SIG_SPLIT.find(&joined) {
        if m.start() >= half.saturating_sub(40) || m.start() > 80 {
            return joined[..m.start()].trim().to_string();
        }
    }
    joined.trim().to_string()
}

fn parse_from(raw: &str) -> (Option<String>, String) {
    let t = raw.trim();
    if t.is_empty() {
        return (None, String::new());
    }
    if let Some(c) = RE_FROM_ANGLE.captures(t) {
        if let Some(email) = c.get(2).or_else(|| c.get(3)).map(|m| m.as_str().trim()) {
            let name = c
                .get(1)
                .map(|m| m.as_str().trim().trim_matches('"'))
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string());
            return (name, email.to_string());
        }
    }
    (None, t.to_string())
}

pub fn parse_email_payload(payload: &Value) -> anyhow::Result<InboundChannelMessage> {
    let item = first_item(payload);
    let from_raw = json_str(
        item,
        &[
            "from",
            "From",
            "sender",
            "Sender",
            "From.Address",
            "from.address",
            "From.Email",
            "email",
        ],
    )
    .unwrap_or_default();
    let (mut sender_name, mut sender_email) = parse_from(&from_raw);
    if sender_name.is_none() {
        sender_name = json_str(
            item,
            &["From.Name", "from.Name", "fromName", "senderName", "name"],
        );
    }
    if sender_email.is_empty() {
        sender_email =
            json_str(item, &["From.Address", "from.address", "ReplyTo"]).unwrap_or_default();
    }

    let subject = json_str(item, &["subject", "Subject"]);
    let body_raw = json_str(
        item,
        &[
            "text",
            "Text",
            "body",
            "Body",
            "RawTextBody",
            "rawTextBody",
            "ExtractedMarkdownMessage",
            "HtmlBody",
            "html",
        ],
    )
    .unwrap_or_default();
    // Prefer plain text; crude HTML strip if needed.
    let body_for_cleanse = if body_raw.contains('<') && body_raw.contains('>') {
        strip_simple_html(&body_raw)
    } else {
        body_raw
    };
    let body_text = cleanse_email_body(&body_for_cleanse);

    let provider_message_id = json_str(
        item,
        &["messageId", "MessageId", "Message-Id", "Uuid", "uuid", "id"],
    )
    .or_else(|| json_str(payload, &["messageId", "MessageId"]));

    let routing_key = json_str(
        item,
        &[
            "to",
            "To",
            "Recipient",
            "recipient",
            "To.Address",
            "deliveredTo",
            "DeliveredTo",
        ],
    )
    .map(|s| parse_from(&s).1);

    let tenant_slug_hint = json_str(payload, &["tenantSlug", "tenant_slug", "slug"])
        .or_else(|| json_str(item, &["tenantSlug", "tenant_slug", "slug"]))
        .map(|s| s.to_lowercase());

    if sender_email.is_empty() && body_text.is_empty() {
        anyhow::bail!("email payload missing sender and body");
    }

    Ok(InboundChannelMessage {
        channel: SourceChannel::Email,
        provider: "brevo".into(),
        provider_message_id,
        sender_identifier: sender_email,
        sender_name,
        subject,
        body_text,
        routing_key,
        tenant_slug_hint,
        raw_payload: payload.clone(),
    })
}

fn strip_simple_html(html: &str) -> String {
    let without_blocks = RE_SCRIPT_STYLE.replace_all(html, " ");
    let text = RE_HTML_TAGS.replace_all(&without_blocks, " ");
    let collapsed = RE_COLLAPSE_WS.replace_all(&text, " ");
    collapsed
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace('\u{a0}', " ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn cleanses_signature_and_history() {
        let raw = "Hi team,\nNeed 2 TEU from Mumbai to Dubai.\n\nThanks,\nJohn\n--\nJohn Doe\nACME Logistics\n\nOn Mon, Jane wrote:\n> prior thread";
        let clean = cleanse_email_body(raw);
        assert!(clean.contains("Need 2 TEU"));
        assert!(!clean.contains("prior thread"));
        assert!(!clean.contains("ACME Logistics"));
    }

    #[test]
    fn parses_brevo_style_payload() {
        let v = json!({
            "tenantSlug": "acme",
            "From": {"Address": "buyer@example.com", "Name": "Buyer Co"},
            "Subject": "Freight quote",
            "RawTextBody": "Name: Ravi\nLocation: Chennai\nQuantity: 1x40HC\n",
            "MessageId": "brevo-abc-123"
        });
        let msg = parse_email_payload(&v).unwrap();
        assert_eq!(msg.sender_identifier, "buyer@example.com");
        assert_eq!(msg.sender_name.as_deref(), Some("Buyer Co"));
        assert_eq!(msg.provider_message_id.as_deref(), Some("brevo-abc-123"));
        assert_eq!(msg.tenant_slug_hint.as_deref(), Some("acme"));
        assert!(msg.body_text.contains("Chennai"));
    }

    #[test]
    fn strips_script_style_and_tags() {
        let html = "<p>Need 2 TEU</p><script>alert(1)</script><style>body{}</style>";
        let text = strip_simple_html(html);
        assert!(text.contains("Need 2 TEU"));
        assert!(!text.contains("alert"));
        assert!(!text.contains("body{}"));
    }
}
