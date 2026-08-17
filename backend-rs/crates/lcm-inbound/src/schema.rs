//! Shared schema for inbound channel messages and structured enquiry extraction.

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SourceChannel {
    Email,
    WhatsApp,
    Sms,
}

impl SourceChannel {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Email => "email",
            Self::WhatsApp => "whatsapp",
            Self::Sms => "sms",
        }
    }

    pub fn provider(self) -> &'static str {
        match self {
            Self::Email => "brevo",
            Self::WhatsApp | Self::Sms => "exotel",
        }
    }
}

/// Alias kept for call-sites that prefer Channel naming.
pub type Channel = SourceChannel;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InboundChannelMessage {
    pub channel: SourceChannel,
    pub provider: String,
    pub provider_message_id: Option<String>,
    /// Email address or E.164-ish phone number.
    pub sender_identifier: String,
    pub sender_name: Option<String>,
    pub subject: Option<String>,
    /// Cleansed body / chat text ready for extraction.
    pub body_text: String,
    /// DID / inbox / WhatsApp business number used for tenant routing.
    pub routing_key: Option<String>,
    /// Optional subdomain / tenant slug hint from payload.
    pub tenant_slug_hint: Option<String>,
    pub raw_payload: Value,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedEnquiryFields {
    pub customer_name: Option<String>,
    pub requirement_intent: Option<String>,
    pub target_location: Option<String>,
    pub quantity: Option<String>,
    pub urgency: Option<String>,
    pub contact_email: Option<String>,
    pub contact_phone: Option<String>,
    /// regex | llm | hybrid | none
    pub extractor: String,
    pub confidence: f64,
    pub needs_human_review: bool,
    pub notes: Option<String>,
}

impl ParsedEnquiryFields {
    pub fn empty(extractor: &str) -> Self {
        Self {
            extractor: extractor.to_string(),
            confidence: 0.0,
            needs_human_review: true,
            ..Default::default()
        }
    }
}
