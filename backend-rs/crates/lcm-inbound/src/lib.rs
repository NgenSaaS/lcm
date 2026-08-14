//! Inbound Message Parsing Engine — channel parsers, two-tier extraction, tenant routing.

pub mod channels;
pub mod extract;
pub mod persist;
pub mod schema;
pub mod security;

pub use channels::{parse_email_payload, parse_sms_payload, parse_whatsapp_payload};
pub use extract::run_extraction_pipeline;
pub use persist::{
    claim_and_parse_message, ingest_raw_message, mark_parse_failed, resolve_tenant_id,
    IngestOutcome,
};
pub use schema::{
    Channel, InboundChannelMessage, ParsedEnquiryFields, SourceChannel,
};
pub use security::{verify_inbound_request, InboundAuthConfig};
