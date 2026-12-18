//! Exotel SMS inbound parsing (incl. multi-segment body concatenation).

use crate::channels::{json_str, normalize_phone};
use crate::schema::{InboundChannelMessage, SourceChannel};
use serde_json::Value;

/// Concatenate multi-segment SMS bodies when Exotel sends `Body` / `Body0` / `Body1` or `SmsParts`.
fn collect_sms_body(payload: &Value) -> String {
    if let Some(parts) = payload.get("SmsParts").and_then(|v| v.as_array()) {
        let joined: String = parts
            .iter()
            .filter_map(|p| {
                p.as_str()
                    .or_else(|| p.get("Body").and_then(|b| b.as_str()))
            })
            .collect();
        if !joined.is_empty() {
            return joined;
        }
    }

    let mut chunks = Vec::new();
    if let Some(b) = json_str(
        payload,
        &["Body", "body", "SmsBody", "Text", "text", "Message"],
    ) {
        chunks.push(b);
    }
    // Body0..BodyN
    for i in 0..16 {
        let key = format!("Body{i}");
        if let Some(b) = payload.get(&key).and_then(|v| v.as_str()) {
            let t = b.trim();
            if !t.is_empty() {
                // Avoid duplicating primary Body if Body0 mirrors it.
                if i == 0 && chunks.first().map(|c| c.as_str()) == Some(t) {
                    continue;
                }
                chunks.push(t.to_string());
            }
        }
    }
    let mut out = chunks.concat();
    // Guardrail: keep up to ~2048 chars for concatenated long SMS.
    if out.len() > 2048 {
        out.truncate(2048);
    }
    out
}

pub fn parse_sms_payload(payload: &Value) -> anyhow::Result<InboundChannelMessage> {
    let from_raw = json_str(
        payload,
        &[
            "From",
            "from",
            "Sender",
            "sender",
            "FromNumber",
            "fromNumber",
            "Mobile",
            "mobile",
        ],
    )
    .unwrap_or_default();
    let sender = normalize_phone(&from_raw);
    if sender.is_empty() {
        anyhow::bail!("sms payload missing sender mobile number");
    }

    let body = collect_sms_body(payload);
    let to_raw = json_str(
        payload,
        &[
            "To",
            "to",
            "ToNumber",
            "toNumber",
            "ExotelNumber",
            "exotelNumber",
            "VirtualNumber",
            "virtualNumber",
        ],
    );
    let routing_key = to_raw
        .as_deref()
        .map(normalize_phone)
        .filter(|s| !s.is_empty());

    let provider_message_id = json_str(
        payload,
        &[
            "SmsSid",
            "smsSid",
            "Sid",
            "sid",
            "MessageSid",
            "messageSid",
            "SmsMessageSid",
            "messageId",
            "MessageId",
        ],
    );

    let tenant_slug_hint =
        json_str(payload, &["tenantSlug", "tenant_slug", "slug"]).map(|s| s.to_lowercase());

    Ok(InboundChannelMessage {
        channel: SourceChannel::Sms,
        provider: "exotel".into(),
        provider_message_id,
        sender_identifier: sender,
        sender_name: None,
        subject: None,
        body_text: body,
        routing_key,
        tenant_slug_hint,
        raw_payload: payload.clone(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn concatenates_multipart_body() {
        let v = json!({
            "From": "+919900112233",
            "To": "1800123456",
            "Body0": "Need container from Nhava Sheva to ",
            "Body1": "Jebel Ali next week qty 3x20GP",
            "SmsSid": "SM999"
        });
        let msg = parse_sms_payload(&v).unwrap();
        assert!(msg.body_text.len() > 160 || msg.body_text.contains("Jebel Ali"));
        assert!(msg.body_text.contains("3x20GP"));
        assert_eq!(msg.sender_identifier, "+919900112233");
        assert_eq!(msg.provider_message_id.as_deref(), Some("SM999"));
    }
}
