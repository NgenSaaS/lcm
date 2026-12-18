//! Exotel incoming SMS (form-encoded or JSON: `SmsSid`, `From`, `To`, `Body`, `Date`).

use super::{parse_ts, phone, str_at, NormalizedMessage};
use serde_json::Value;

pub fn parse_exotel_sms(payload: &Value) -> Vec<NormalizedMessage> {
    let sid = str_at(payload, &["SmsSid", "sms_sid", "Sid", "sid", "MessageSid"]);
    let from = str_at(payload, &["From", "from", "FromNumber", "Mobile"]).and_then(phone);
    let to = str_at(payload, &["To", "to", "ToNumber", "ExotelNumber"]).and_then(phone);
    let (Some(sid), Some(sender), Some(recipient)) = (sid, from, to) else {
        return vec![];
    };
    vec![NormalizedMessage {
        provider: "exotel".into(),
        provider_message_id: format!("sms:{sid}"),
        channel: "sms".into(),
        conversation_key: format!("sms:{recipient}:{sender}"),
        recipient,
        sender,
        sender_display_name: None,
        subject: None,
        body_text: str_at(payload, &["Body", "body", "Message", "text"])
            .unwrap_or("")
            .trim()
            .to_string(),
        thread_id: None,
        received_at: parse_ts(payload.get("Date").or(payload.get("DateSent"))),
        attachments: vec![],
        raw_payload: payload.clone(),
    }]
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_exotel_sms() {
        let v = json!({"SmsSid": "abc", "From": "09900112233", "To": "+91 80001 11222",
                       "Body": "Quote 5 CBM LCL Chennai to Dubai", "Date": "2026-11-16 10:00:00"});
        let m = parse_exotel_sms(&v);
        assert_eq!(m.len(), 1);
        assert_eq!(m[0].provider_message_id, "sms:abc");
        assert_eq!(m[0].recipient, "+918000111222");
        assert!(m[0].body_text.contains("LCL"));
    }

    #[test]
    fn rejects_payload_without_numbers() {
        assert!(parse_exotel_sms(&json!({"SmsSid": "abc", "Body": "x"})).is_empty());
    }
}
