//! Two-tier extraction: deterministic regex templates + optional LLM JSON mode.

mod llm;
mod regex_rules;

pub use llm::extract_with_llm;
pub use regex_rules::extract_with_regex;

use crate::schema::{InboundChannelMessage, ParsedEnquiryFields};

/// Run deterministic rules first; fall back / enrich with LLM for conversational text.
pub async fn run_extraction_pipeline(msg: &InboundChannelMessage) -> ParsedEnquiryFields {
    let regex_hit = extract_with_regex(&msg.body_text);
    let regex_strong = regex_hit.confidence >= 0.7
        && regex_hit.customer_name.is_some()
        && (regex_hit.requirement_intent.is_some() || regex_hit.target_location.is_some());

    if regex_strong {
        let mut out = regex_hit;
        out.extractor = "regex".into();
        fill_channel_contacts(&mut out, msg);
        return out;
    }

    match extract_with_llm(msg).await {
        Ok(mut llm) => {
            // Merge: prefer explicit regex fields when present.
            merge_prefer_left(&mut llm, &regex_hit);
            llm.extractor = if regex_hit.confidence > 0.2 {
                "hybrid".into()
            } else {
                "llm".into()
            };
            fill_channel_contacts(&mut llm, msg);
            llm
        }
        Err(err) => {
            tracing::debug!(error = %err, "inbound LLM extraction skipped");
            let mut out = if regex_hit.confidence > 0.0 {
                regex_hit
            } else {
                heuristic_conversational(&msg.body_text)
            };
            if out.extractor.is_empty() {
                out.extractor = "heuristic".into();
            }
            fill_channel_contacts(&mut out, msg);
            out
        }
    }
}

fn fill_channel_contacts(fields: &mut ParsedEnquiryFields, msg: &InboundChannelMessage) {
    if fields.contact_email.is_none() && msg.sender_identifier.contains('@') {
        fields.contact_email = Some(msg.sender_identifier.clone());
    }
    if fields.contact_phone.is_none() && !msg.sender_identifier.contains('@') {
        fields.contact_phone = Some(msg.sender_identifier.clone());
    }
    if fields.customer_name.is_none() {
        fields.customer_name = msg.sender_name.clone();
    }
    if fields.notes.is_none() {
        let mut notes = String::new();
        if let Some(s) = &msg.subject {
            notes.push_str(s);
            notes.push('\n');
        }
        notes.push_str(&msg.body_text);
        if notes.len() > 2000 {
            notes.truncate(2000);
        }
        fields.notes = Some(notes);
    }
    fields.needs_human_review = fields.confidence < 0.85
        || fields.requirement_intent.is_none()
        || fields.customer_name.is_none();
}

fn merge_prefer_left(base: &mut ParsedEnquiryFields, overlay: &ParsedEnquiryFields) {
    // Prefer overlay (regex) when it has a value.
    macro_rules! prefer {
        ($field:ident) => {
            if overlay.$field.is_some() {
                base.$field = overlay.$field.clone();
            }
        };
    }
    prefer!(customer_name);
    prefer!(requirement_intent);
    prefer!(target_location);
    prefer!(quantity);
    prefer!(urgency);
    prefer!(contact_email);
    prefer!(contact_phone);
    if overlay.confidence > base.confidence {
        base.confidence = (base.confidence + overlay.confidence) / 2.0 + 0.1;
    }
}

/// Lightweight conversational fallback when neither regex nor LLM succeed.
fn heuristic_conversational(text: &str) -> ParsedEnquiryFields {
    let lower = text.to_lowercase();
    let mut fields = ParsedEnquiryFields::empty("heuristic");
    fields.notes = Some(text.chars().take(2000).collect());

    let urgency_words = [
        "asap",
        "urgent",
        "immediately",
        "today",
        "tonight",
        "priority",
    ];
    if urgency_words.iter().any(|w| lower.contains(w)) {
        fields.urgency = Some("high".into());
        fields.confidence += 0.15;
    }

    let intent_words = [
        ("quote", "freight_quote"),
        ("quotation", "freight_quote"),
        ("ship", "shipping"),
        ("export", "export"),
        ("import", "import"),
        ("container", "container_booking"),
        ("air freight", "air_freight"),
        ("courier", "courier"),
    ];
    for (w, intent) in intent_words {
        if lower.contains(w) {
            fields.requirement_intent = Some(intent.into());
            fields.confidence += 0.2;
            break;
        }
    }

    // Crude "to <Place>" / "from <Place>"
    if let Some(cap) = regex::Regex::new(r"(?i)\b(?:to|for)\s+([A-Z][A-Za-z ]{2,40})")
        .ok()
        .and_then(|re| re.captures(text))
    {
        fields.target_location = Some(cap[1].trim().to_string());
        fields.confidence += 0.15;
    }

    if let Some(cap) = regex::Regex::new(
        r"(?i)\b(\d+\s*x\s*\d{2}\s*(?:gp|hc|hq|rf)?|\d+\s*(?:teu|mt|kg|tons?|cbm))\b",
    )
    .ok()
    .and_then(|re| re.captures(text))
    {
        fields.quantity = Some(cap[1].trim().to_string());
        fields.confidence += 0.15;
    }

    fields.confidence = fields.confidence.min(0.65);
    fields
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::schema::SourceChannel;
    use serde_json::json;

    #[tokio::test]
    async fn regex_template_short_circuits_llm() {
        let msg = InboundChannelMessage {
            channel: SourceChannel::Email,
            provider: "brevo".into(),
            provider_message_id: Some("1".into()),
            sender_identifier: "a@b.com".into(),
            sender_name: None,
            subject: Some("Enquiry".into()),
            body_text: "Name: Priya Sharma\nRequirement: Ocean export\nLocation: Mundra\nQuantity: 2 TEU\nUrgency: High\n".into(),
            routing_key: None,
            tenant_slug_hint: None,
            raw_payload: json!({}),
        };
        let out = run_extraction_pipeline(&msg).await;
        assert_eq!(out.extractor, "regex");
        assert_eq!(out.customer_name.as_deref(), Some("Priya Sharma"));
        assert_eq!(out.target_location.as_deref(), Some("Mundra"));
        assert!(out.confidence >= 0.7);
    }
}
