//! Exotel WhatsApp incoming-message callbacks.
//!
//! Exotel documents more than one payload shape; all are accepted:
//! * `{"whatsapp": {"messages": [{"callback_type": "incoming_message", "sid", "from", "to",
//!    "profile_name", "timestamp", "content": {"type": "text", "text": {"body"}}}]}}`
//! * `{"event": "incoming_message", "message": {"id", "from", "to", "timestamp", "type", "text": {"body"}}}`
//! * legacy flat form fields (`SmsSid`, `From`, `To`, `Body`).
//!
//! Delivery reports and other non-incoming callbacks produce no messages.

use super::{parse_ts, phone, str_at, AttachmentMeta, NormalizedMessage};
use serde_json::Value;

fn content_text_and_media(c: &Value) -> (String, Vec<AttachmentMeta>) {
    let kind = str_at(c, &["type"]).unwrap_or("text");
    let mut media = Vec::new();
    let text = match kind {
        "text" => str_at(c, &["text.body", "text"]).unwrap_or("").to_string(),
        "image" | "document" | "video" | "audio" => {
            let obj = c.get(kind).cloned().unwrap_or(Value::Null);
            media.push(AttachmentMeta {
                filename: str_at(&obj, &["filename", "file_name"]).map(str::to_string),
                content_type: str_at(&obj, &["mime_type", "content_type"])
                    .map(str::to_string)
                    .or_else(|| Some(kind.to_string())),
                size_bytes: obj.get("size").and_then(|n| n.as_i64()),
                provider_ref: str_at(&obj, &["url", "link", "id"]).map(str::to_string),
            });
            str_at(&obj, &["caption"]).unwrap_or("").to_string()
        }
        "button" => str_at(c, &["button.text", "button.payload"])
            .unwrap_or("")
            .to_string(),
        "interactive" => str_at(
            c,
            &[
                "interactive.button_reply.title",
                "interactive.list_reply.title",
            ],
        )
        .unwrap_or("")
        .to_string(),
        _ => String::new(),
    };
    (text, media)
}

fn build(
    sid: Option<&str>,
    from: Option<&str>,
    to: Option<&str>,
    name: Option<&str>,
    ts: Option<&Value>,
    body: String,
    attachments: Vec<AttachmentMeta>,
    raw: &Value,
) -> Option<NormalizedMessage> {
    let sender = phone(from?)?;
    let recipient = phone(to?)?;
    let sid = sid?.to_string();
    Some(NormalizedMessage {
        provider: "exotel".into(),
        provider_message_id: format!("wa:{sid}"),
        channel: "whatsapp".into(),
        conversation_key: format!("whatsapp:{recipient}:{sender}"),
        recipient,
        sender,
        sender_display_name: name.map(str::to_string),
        subject: None,
        body_text: body.trim().to_string(),
        thread_id: None,
        received_at: parse_ts(ts),
        attachments,
        raw_payload: raw.clone(),
    })
}

pub fn parse_exotel_whatsapp(payload: &Value) -> Vec<NormalizedMessage> {
    // Shape 1: whatsapp.messages[]
    if let Some(msgs) = payload
        .get("whatsapp")
        .and_then(|w| w.get("messages"))
        .and_then(|m| m.as_array())
    {
        return msgs
            .iter()
            .filter(|m| {
                str_at(m, &["callback_type"])
                    .map(|t| t == "incoming_message" || t == "icm")
                    .unwrap_or(true)
            })
            .filter_map(|m| {
                let (body, media) = m
                    .get("content")
                    .map(content_text_and_media)
                    .unwrap_or_default();
                build(
                    str_at(m, &["sid", "message_sid", "id"]),
                    str_at(m, &["from"]),
                    str_at(m, &["to"]),
                    str_at(m, &["profile_name"]),
                    m.get("timestamp"),
                    body,
                    media,
                    m,
                )
            })
            .collect();
    }
    // Shape 2: {"event": "incoming_message", "message": {...}}
    if let Some(m) = payload.get("message").filter(|m| m.is_object()) {
        if str_at(payload, &["event", "type"])
            .map(|e| e.contains("incoming"))
            .unwrap_or(true)
        {
            let (body, media) = content_text_and_media(m.get("content").unwrap_or(m));
            return build(
                str_at(m, &["id", "sid", "message_sid"]).or(str_at(payload, &["message_sid"])),
                str_at(m, &["from"]).or(str_at(payload, &["from"])),
                str_at(m, &["to"]).or(str_at(payload, &["to"])),
                str_at(payload, &["contact.profile.name"]),
                m.get("timestamp"),
                body,
                media,
                payload,
            )
            .into_iter()
            .collect();
        }
        return vec![];
    }
    // Shape 3: legacy flat fields.
    build(
        str_at(payload, &["SmsSid", "MessageSid", "Sid", "sid"]),
        str_at(payload, &["From", "from", "WaId"]),
        str_at(payload, &["To", "to", "ExotelNumber"]),
        str_at(payload, &["ProfileName", "profile_name"]),
        payload.get("Timestamp").or(payload.get("DateSent")),
        str_at(payload, &["Body", "body", "Text"])
            .unwrap_or("")
            .to_string(),
        vec![],
        payload,
    )
    .into_iter()
    .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_documented_icm_shape() {
        let v = json!({"whatsapp": {"messages": [
            {"callback_type": "incoming_message", "sid": "b4352d7", "from": "919876543210",
             "profile_name": "Asha", "to": "918000111222", "timestamp": "1763270000",
             "content": {"type": "text", "text": {"body": "Need 20MT to Rotterdam"}}},
            {"callback_type": "dlr", "sid": "x", "from": "1", "to": "2"}
        ]}});
        let m = parse_exotel_whatsapp(&v);
        assert_eq!(m.len(), 1);
        assert_eq!(m[0].sender, "+919876543210");
        assert_eq!(m[0].recipient, "+918000111222");
        assert_eq!(m[0].provider_message_id, "wa:b4352d7");
        assert_eq!(m[0].body_text, "Need 20MT to Rotterdam");
        assert_eq!(
            m[0].conversation_key,
            "whatsapp:+918000111222:+919876543210"
        );
    }

    #[test]
    fn image_caption_becomes_body_and_media_is_recorded() {
        let v = json!({"whatsapp": {"messages": [{"callback_type": "incoming_message", "sid": "s1",
            "from": "+919876543210", "to": "+918000111222",
            "content": {"type": "image", "image": {"url": "https://exotel.example/abc.jpeg", "caption": "packing list"}}}]}});
        let m = parse_exotel_whatsapp(&v);
        assert_eq!(m[0].body_text, "packing list");
        assert_eq!(m[0].attachments.len(), 1);
    }

    #[test]
    fn parses_event_message_and_flat_shapes() {
        let v = json!({"event": "incoming_message", "message": {"id": "msg_in_001",
            "from": "+919876543210", "to": "+919876500001", "type": "text", "text": {"body": "hi"}}});
        assert_eq!(
            parse_exotel_whatsapp(&v)[0].provider_message_id,
            "wa:msg_in_001"
        );
        let flat =
            json!({"SmsSid": "WA1", "From": "919876543210", "To": "918000111222", "Body": "x"});
        assert_eq!(parse_exotel_whatsapp(&flat).len(), 1);
    }
}
