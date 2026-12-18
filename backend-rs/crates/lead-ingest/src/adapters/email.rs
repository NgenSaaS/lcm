//! Brevo inbound-parsing webhook (`{"items": [ ... ]}`).
//!
//! One e-mail addressed to several recipients (To + Cc) yields one normalised message per
//! recipient address, so each receiving sales channel is resolved independently; duplicate
//! detection later collapses copies of the same request.

use super::{email_addr, parse_ts, str_at, strip_html, AttachmentMeta, NormalizedMessage};
use serde_json::Value;

fn addresses(v: Option<&Value>) -> Vec<String> {
    let Some(v) = v else { return vec![] };
    let mut out = Vec::new();
    let mut push = |x: &Value| {
        let raw = x
            .get("Address")
            .or_else(|| x.get("address"))
            .and_then(|a| a.as_str())
            .or_else(|| x.as_str());
        if let Some(a) = raw.and_then(email_addr) {
            if !out.contains(&a) {
                out.push(a);
            }
        }
    };
    match v {
        Value::Array(items) => items.iter().for_each(&mut push),
        Value::String(s) => s
            .split(',')
            .for_each(|p| push(&Value::String(p.to_string()))),
        other => push(other),
    }
    out
}

fn clean_id(s: &str) -> String {
    s.trim()
        .trim_start_matches('<')
        .trim_end_matches('>')
        .to_string()
}

fn first_reference(headers: Option<&Value>) -> Option<String> {
    let refs = headers?
        .get("References")
        .or_else(|| headers?.get("references"))?
        .as_str()?;
    refs.split_whitespace().next().map(clean_id)
}

pub fn parse_brevo_inbound(payload: &Value) -> Vec<NormalizedMessage> {
    let items: Vec<&Value> = match payload.get("items").and_then(|v| v.as_array()) {
        Some(a) => a.iter().collect(),
        None => vec![payload],
    };
    let mut out = Vec::new();
    for item in items {
        let Some(sender) = item
            .get("From")
            .or_else(|| item.get("from"))
            .and_then(|f| {
                f.get("Address")
                    .or_else(|| f.get("address"))
                    .and_then(|a| a.as_str())
                    .or_else(|| f.as_str())
            })
            .and_then(email_addr)
        else {
            continue;
        };
        let display = item
            .get("From")
            .and_then(|f| f.get("Name"))
            .and_then(|n| n.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let message_id = str_at(item, &["MessageId", "messageId", "Message-Id"])
            .map(clean_id)
            .or_else(|| {
                item.get("Uuid")
                    .and_then(|u| u.as_array())
                    .and_then(|a| a.first())
                    .and_then(|x| x.as_str())
                    .map(str::to_string)
            });
        let Some(message_id) = message_id else {
            continue;
        };
        let body = str_at(item, &["ExtractedMarkdownMessage", "RawTextBody", "text"])
            .map(str::to_string)
            .or_else(|| str_at(item, &["RawHtmlBody", "html"]).map(strip_html))
            .unwrap_or_default();
        let in_reply_to = str_at(item, &["InReplyTo", "inReplyTo"]).map(clean_id);
        let root = first_reference(item.get("Headers"))
            .or_else(|| in_reply_to.clone())
            .unwrap_or_else(|| message_id.clone());
        let attachments: Vec<AttachmentMeta> = item
            .get("Attachments")
            .and_then(|a| a.as_array())
            .map(|arr| {
                arr.iter()
                    .map(|a| AttachmentMeta {
                        filename: str_at(a, &["Name"]).map(str::to_string),
                        content_type: str_at(a, &["ContentType"]).map(str::to_string),
                        size_bytes: a.get("ContentLength").and_then(|n| n.as_i64()),
                        provider_ref: str_at(a, &["DownloadToken"]).map(str::to_string),
                    })
                    .collect()
            })
            .unwrap_or_default();
        let mut recipients = addresses(item.get("To"));
        for cc in addresses(item.get("Cc")) {
            if !recipients.contains(&cc) {
                recipients.push(cc);
            }
        }
        for recipient in recipients {
            out.push(NormalizedMessage {
                provider: "brevo".into(),
                provider_message_id: format!("{message_id}#{recipient}"),
                channel: "email".into(),
                recipient,
                sender: sender.clone(),
                sender_display_name: display.clone(),
                subject: str_at(item, &["Subject", "subject"]).map(str::to_string),
                body_text: body.trim().to_string(),
                thread_id: in_reply_to.clone(),
                conversation_key: format!("email:{root}"),
                received_at: parse_ts(item.get("SentAtDate")),
                attachments: attachments.clone(),
                raw_payload: item.clone(),
            });
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_brevo_items_and_fans_out_recipients() {
        let v = json!({"items": [{
            "Uuid": ["a1"],
            "MessageId": "<CAF123@mail.client.com>",
            "InReplyTo": "<root@mail.forwarder.com>",
            "From": {"Name": "Totally The CEO", "Address": "Ops@Client.com"},
            "To": [{"Name": "John", "Address": "john@forwarder.com"}],
            "Cc": [{"Name": "Desk", "Address": "desk@forwarder.com"}],
            "Subject": "RFQ 2x40HC Chennai-Hamburg",
            "RawTextBody": "full text with quoted history",
            "ExtractedMarkdownMessage": "Please quote 2x40HC Chennai to Hamburg",
            "SentAtDate": "Mon, 16 Nov 2026 10:00:00 +0530",
            "Headers": {"References": "<root@mail.forwarder.com> <x@y>"},
            "Attachments": [{"Name": "PL.pdf", "ContentType": "application/pdf", "ContentLength": 1234, "DownloadToken": "tok"}]
        }]});
        let msgs = parse_brevo_inbound(&v);
        assert_eq!(msgs.len(), 2);
        let m = &msgs[0];
        assert_eq!(m.sender, "ops@client.com");
        assert_eq!(m.recipient, "john@forwarder.com");
        assert_eq!(msgs[1].recipient, "desk@forwarder.com");
        assert_eq!(
            m.provider_message_id,
            "CAF123@mail.client.com#john@forwarder.com"
        );
        assert_eq!(m.body_text, "Please quote 2x40HC Chennai to Hamburg");
        assert_eq!(m.conversation_key, "email:root@mail.forwarder.com");
        assert_eq!(m.thread_id.as_deref(), Some("root@mail.forwarder.com"));
        assert_eq!(m.attachments[0].provider_ref.as_deref(), Some("tok"));
        // Display name is kept for UI only; identity is the address.
        assert_eq!(m.sender_display_name.as_deref(), Some("Totally The CEO"));
    }

    #[test]
    fn skips_items_without_sender_or_id() {
        let v = json!({"items": [{"To": [{"Address": "a@b.com"}]}]});
        assert!(parse_brevo_inbound(&v).is_empty());
    }
}
