//! Exotel WhatsApp inbound parsing.

use crate::channels::{json_str, normalize_phone};
use crate::schema::{InboundChannelMessage, SourceChannel};
use serde_json::Value;

pub fn parse_whatsapp_payload(payload: &Value) -> anyhow::Result<InboundChannelMessage> {
    let from_raw = json_str(
        payload,
        &[
            "From",
            "from",
            "WaId",
            "waId",
            "WhatsappNumber",
            "whatsappNumber",
            "CustomerNumber",
            "customerNumber",
            "sender",
        ],
    )
    .unwrap_or_default();
    let sender = normalize_phone(&from_raw);
    if sender.is_empty() {
        anyhow::bail!("whatsapp payload missing sender phone");
    }

    let body = json_str(
        payload,
        &[
            "Body",
            "body",
            "Message",
            "message",
            "Text",
            "text",
            "Content",
            "content",
            "SmsContent",
        ],
    )
    .unwrap_or_default();

    let to_raw = json_str(
        payload,
        &[
            "To",
            "to",
            "ExotelNumber",
            "exotelNumber",
            "BusinessNumber",
            "businessNumber",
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
            "MessageSid",
            "messageSid",
            "Sid",
            "sid",
            "WaMessageId",
            "messageId",
            "MessageId",
        ],
    );

    let tenant_slug_hint =
        json_str(payload, &["tenantSlug", "tenant_slug", "slug"]).map(|s| s.to_lowercase());

    Ok(InboundChannelMessage {
        channel: SourceChannel::WhatsApp,
        provider: "exotel".into(),
        provider_message_id,
        sender_identifier: sender,
        sender_name: json_str(
            payload,
            &["ProfileName", "profileName", "CustomerName", "name"],
        ),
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
    fn parses_exotel_whatsapp() {
        let v = json!({
            "From": "919876543210",
            "To": "918000111222",
            "Body": "Need export quote for 20MT to Rotterdam ASAP",
            "SmsSid": "WA12345",
            "ProfileName": "Asha"
        });
        let msg = parse_whatsapp_payload(&v).unwrap();
        assert_eq!(msg.sender_identifier, "+919876543210");
        assert_eq!(msg.routing_key.as_deref(), Some("+918000111222"));
        assert_eq!(msg.provider_message_id.as_deref(), Some("WA12345"));
        assert!(msg.body_text.contains("Rotterdam"));
    }
}
