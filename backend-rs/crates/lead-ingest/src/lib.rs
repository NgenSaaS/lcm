//! lead-ingest — independently deployable microservice that turns client messages sent to sales
//! members' registered e-mail / WhatsApp / SMS channels into CRM enquiry drafts (ADR-0003).
//!
//! Pipeline per message: provider webhook → adapter normalisation → idempotent store + job
//! (one transaction) → worker claims job → CRM identity resolution (recipient = sales channel,
//! sender = registered client contact) → LLM classification + extraction (untrusted input,
//! schema-validated JSON) → grounding check (drop values not present in the message) → duplicate
//! detection / follow-up linking → signed CRM hand-off. Retries with backoff; dead-letter queue.

pub mod adapters;
pub mod attachments;
pub mod config;
pub mod crm;
pub mod db;
pub mod dedupe;
pub mod grounding;
pub mod http;
pub mod llm;
pub mod pipeline;
pub mod worker;

pub use config::Config;
