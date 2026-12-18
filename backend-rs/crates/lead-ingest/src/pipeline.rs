//! Processing pipeline for one stored message (run by the worker; idempotent on re-runs).

use crate::crm::{CrmClient, CrmError, DraftSubmission};
use crate::db::{self, MessageUpdate};
use crate::dedupe;
use crate::grounding;
use crate::llm::{LlmError, LlmInput, LlmRouter};
use lcm_enquiry::automation::DRAFT_CREATING;
use serde_json::{json, Value};
use sqlx::PgPool;
use std::sync::Arc;

#[derive(Clone)]
pub struct Ctx {
    pub db: PgPool,
    pub crm: CrmClient,
    pub llm: Arc<LlmRouter>,
    pub max_body_chars: usize,
}

#[derive(Debug)]
pub enum ProcessError {
    Transient(anyhow::Error),
    Permanent(anyhow::Error),
}

impl std::fmt::Display for ProcessError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ProcessError::Transient(e) => write!(f, "{e:#}"),
            ProcessError::Permanent(e) => write!(f, "{e:#}"),
        }
    }
}

impl From<CrmError> for ProcessError {
    fn from(e: CrmError) -> Self {
        match e {
            CrmError::Transient(e) => ProcessError::Transient(e),
            CrmError::Permanent(e) => ProcessError::Permanent(e),
        }
    }
}

impl From<LlmError> for ProcessError {
    fn from(e: LlmError) -> Self {
        match e {
            LlmError::Transient(e) => ProcessError::Transient(e),
            LlmError::Permanent(e) => ProcessError::Permanent(e),
        }
    }
}

impl From<anyhow::Error> for ProcessError {
    fn from(e: anyhow::Error) -> Self {
        // Database errors are usually transient (connection / failover).
        ProcessError::Transient(e)
    }
}

impl From<sqlx::Error> for ProcessError {
    fn from(e: sqlx::Error) -> Self {
        ProcessError::Transient(e.into())
    }
}

/// Final state of a processed message (also the value stored in `inbound_messages.status`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Outcome {
    ChannelVerified,
    Rejected(&'static str),
    Ignored(String),
    DraftCreated { draft_id: String, duplicate: bool },
    FollowUpLinked { enquiry_id: String },
    NeedsReview(String),
    AlreadyProcessed(String),
}

const FOLLOW_UP_KINDS: &[(&str, &str)] = &[
    ("EXISTING_ENQUIRY_FOLLOW_UP", "inbound_followup"),
    ("RATE_NEGOTIATION", "rate_negotiation"),
    ("SHIPMENT_STATUS_REQUEST", "status_request"),
    ("BOOKING_CONFIRMATION", "booking_confirmation"),
];

fn has_verification_code(text: &str) -> bool {
    let up = text.to_uppercase();
    up.match_indices("LCM").any(|(i, _)| {
        let rest: String = up[i + 3..]
            .chars()
            .skip_while(|c| *c == '-' || *c == ' ')
            .take_while(|c| c.is_ascii_digit())
            .collect();
        rest.len() == 6
    })
}

pub async fn process(ctx: &Ctx, message_id: &str) -> Result<Outcome, ProcessError> {
    let Some(stored) = db::load_message(&ctx.db, message_id).await? else {
        return Err(ProcessError::Permanent(anyhow::anyhow!(
            "message {message_id} not found"
        )));
    };
    if !matches!(stored.status.as_str(), "RECEIVED" | "PROCESSING") {
        return Ok(Outcome::AlreadyProcessed(stored.status));
    }
    let m = &stored.msg;
    db::update_message(
        &ctx.db,
        message_id,
        &MessageUpdate {
            status: "PROCESSING",
            ..Default::default()
        },
    )
    .await?;
    let text = m.classifier_text(ctx.max_body_chars);

    // 1. Channel verification by inbound proof (handled before any business processing).
    if has_verification_code(&text)
        && ctx
            .crm
            .verify_inbound(&m.channel, &m.recipient, &text)
            .await?
    {
        db::update_message(
            &ctx.db,
            message_id,
            &MessageUpdate {
                status: "CHANNEL_VERIFICATION",
                reason: Some("sales channel verified by inbound proof"),
                ..Default::default()
            },
        )
        .await?;
        db::audit(
            &ctx.db,
            message_id,
            None,
            "channel_verified",
            json!({"recipient": m.recipient}),
        )
        .await?;
        return Ok(Outcome::ChannelVerified);
    }

    // 2. Identity: recipient must be a monitored sales channel, sender a registered client contact.
    let id = ctx
        .crm
        .resolve_identity(&m.channel, &m.recipient, &m.sender)
        .await?;
    let rejected = match id.decision.as_str() {
        "accept" => None,
        "unknown_recipient" => Some("REJECTED_UNKNOWN_RECIPIENT"),
        "recipient_not_monitored" => Some("REJECTED_NOT_MONITORED"),
        "unknown_sender" => Some("REJECTED_UNKNOWN_SENDER"),
        "inactive_client" => Some("REJECTED_INACTIVE_CLIENT"),
        _ => Some("REJECTED_INVALID"),
    };
    let base = MessageUpdate {
        status: "PROCESSING",
        tenant_id: id.tenant_id.as_deref(),
        branch_id: id.branch_id.as_deref(),
        sales_user_id: id.sales_user_id.as_deref(),
        sales_channel_id: id.sales_channel_id.as_deref(),
        client_id: id.client_id.as_deref(),
        contact_identifier_id: id.contact_identifier_id.as_deref(),
        ..Default::default()
    };
    if let Some(status) = rejected {
        db::update_message(
            &ctx.db,
            message_id,
            &MessageUpdate {
                status,
                reason: Some(&id.decision),
                ..base.clone()
            },
        )
        .await?;
        db::audit(
            &ctx.db,
            message_id,
            id.tenant_id.as_deref(),
            "identity_rejected",
            json!({"decision": id.decision}),
        )
        .await?;
        return Ok(Outcome::Rejected(status));
    }
    let (Some(tenant_id), Some(sales_user_id), Some(client_id)) = (
        id.tenant_id.clone(),
        id.sales_user_id.clone(),
        id.client_id.clone(),
    ) else {
        return Err(ProcessError::Permanent(anyhow::anyhow!(
            "CRM accepted identity without ids"
        )));
    };
    db::audit(
        &ctx.db,
        message_id,
        Some(&tenant_id),
        "identity_resolved",
        json!({"salesUserId": sales_user_id, "clientId": client_id}),
    )
    .await?;

    // 3. Classification + extraction on untrusted input.
    let out = ctx
        .llm
        .analyze(&LlmInput {
            channel: m.channel.clone(),
            text: text.clone(),
            client_name: id.client_name.clone(),
        })
        .await?;
    db::record_classification(&ctx.db, message_id, &out).await?;

    // 4. Grounding: drop anything the message does not actually say.
    let mut extracted = out.extracted.clone();
    let ungrounded = grounding::ground(&mut extracted, &text);
    let mut field_confidence = out.field_confidence.clone();
    for f in &ungrounded {
        field_confidence.remove(f);
    }
    let missing = extracted.missing_mandatory();
    db::record_extraction(
        &ctx.db,
        message_id,
        &serde_json::to_value(&extracted).unwrap_or(Value::Null),
        &Value::Object(field_confidence.clone()),
        &ungrounded,
        &missing,
        &out.referenced_enquiry_refs,
    )
    .await?;
    let classified = MessageUpdate {
        classification: Some(&out.classification),
        ..base.clone()
    };

    // 5a. Follow-ups attach to an existing enquiry (never a new draft).
    if let Some((_, kind)) = FOLLOW_UP_KINDS
        .iter()
        .find(|(c, _)| *c == out.classification)
    {
        let (_, conv_enquiry) =
            db::find_conversation_links(&ctx.db, &m.conversation_key, message_id, &tenant_id)
                .await?;
        let enquiry_id = match conv_enquiry {
            Some(e) => Some(e),
            None => {
                let cands = ctx.crm.enquiry_candidates(&tenant_id, &client_id).await?;
                dedupe::link_followup(&text, &out.referenced_enquiry_refs, &extracted, &cands)
                    .map(|c| c.id.clone())
            }
        };
        let Some(enquiry_id) = enquiry_id else {
            let reason = "follow-up could not be matched to an open enquiry";
            db::update_message(
                &ctx.db,
                message_id,
                &MessageUpdate {
                    status: "NEEDS_REVIEW",
                    reason: Some(reason),
                    ..classified
                },
            )
            .await?;
            db::audit(
                &ctx.db,
                message_id,
                Some(&tenant_id),
                "followup_unmatched",
                json!({"classification": out.classification}),
            )
            .await?;
            return Ok(Outcome::NeedsReview(reason.into()));
        };
        let summary = extracted
            .summary
            .clone()
            .unwrap_or_else(|| text.chars().take(280).collect());
        ctx.crm
            .submit_activity(&json!({
                "tenantId": tenant_id, "enquiryId": enquiry_id, "kind": kind, "channel": m.channel,
                "sourceRef": message_id, "summary": summary, "salesUserId": sales_user_id,
                "detail": {"classification": out.classification, "confidence": out.confidence, "sender": m.sender}
            }))
            .await?;
        db::update_message(
            &ctx.db,
            message_id,
            &MessageUpdate {
                status: "FOLLOW_UP_LINKED",
                crm_enquiry_id: Some(&enquiry_id),
                ..classified
            },
        )
        .await?;
        db::log_notification(
            &ctx.db,
            message_id,
            Some(&tenant_id),
            Some(&sales_user_id),
            "crm_followup_submitted",
            "sent",
            json!({"enquiryId": enquiry_id}),
        )
        .await?;
        return Ok(Outcome::FollowUpLinked { enquiry_id });
    }

    // 5b. Not draft-creating (spam / general communication).
    if !DRAFT_CREATING.contains(&out.classification.as_str()) {
        db::update_message(
            &ctx.db,
            message_id,
            &MessageUpdate {
                status: "IGNORED",
                reason: Some(&out.classification),
                ..classified
            },
        )
        .await?;
        return Ok(Outcome::Ignored(out.classification.clone()));
    }

    // 5c. Duplicate detection: same body from the same sender, same conversation, same shipment.
    // Serialised per client: two copies of one enquiry arriving together (e.g. sent to two of the
    // member's addresses) must not both pass the checks before either draft exists. The lock is
    // transaction-scoped (PgBouncer-safe) and held until this message's draft is recorded.
    let mut dedupe_lock = ctx.db.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))")
        .bind(format!("lead_ingest:dedupe:{tenant_id}:{client_id}"))
        .execute(&mut *dedupe_lock)
        .await?;
    let mut duplicate_of: Option<String> = None;
    if let Some((other_msg, draft)) = db::find_same_body(&ctx.db, m, message_id, 24).await? {
        db::record_duplicate(
            &ctx.db,
            message_id,
            Some(&tenant_id),
            Some(&client_id),
            "same_body",
            None,
            Some(&other_msg),
            Some(&draft),
            1.0,
        )
        .await?;
        duplicate_of = Some(draft);
    }
    if duplicate_of.is_none() {
        let (conv_draft, _) =
            db::find_conversation_links(&ctx.db, &m.conversation_key, message_id, &tenant_id)
                .await?;
        if let Some(d) = conv_draft {
            db::record_duplicate(
                &ctx.db,
                message_id,
                Some(&tenant_id),
                Some(&client_id),
                "conversation",
                None,
                None,
                Some(&d),
                0.9,
            )
            .await?;
            duplicate_of = Some(d);
        }
    }
    if duplicate_of.is_none() {
        let recent = ctx.crm.recent_drafts(&tenant_id, &client_id, 72).await?;
        if let Some((d, score)) = dedupe::matching_draft(&extracted, &recent) {
            let fp = dedupe::shipment_fingerprint(&client_id, &extracted);
            db::record_duplicate(
                &ctx.db,
                message_id,
                Some(&tenant_id),
                Some(&client_id),
                "shipment_fingerprint",
                fp.as_deref(),
                None,
                Some(&d.id),
                score,
            )
            .await?;
            duplicate_of = Some(d.id.clone());
        }
    }

    // 6. Hand the draft to the CRM (idempotent on our message id).
    let res = ctx
        .crm
        .submit_draft(&DraftSubmission {
            tenant_id: tenant_id.clone(),
            sales_user_id: sales_user_id.clone(),
            client_id: client_id.clone(),
            contact_identifier_id: id.contact_identifier_id.clone(),
            channel: m.channel.clone(),
            source_ref: message_id.to_string(),
            conversation_key: Some(m.conversation_key.clone()),
            classification: out.classification.clone(),
            confidence: out.confidence,
            field_confidence: Some(Value::Object(field_confidence)),
            extracted,
            duplicate_of_draft_id: duplicate_of.clone(),
            sender_identifier: Some(m.sender.clone()),
            subject: m.subject.clone(),
        })
        .await?;
    let duplicate = res.status == "DUPLICATE";
    db::update_message(
        &ctx.db,
        message_id,
        &MessageUpdate {
            status: if duplicate {
                "DUPLICATE"
            } else {
                "DRAFT_CREATED"
            },
            crm_draft_id: Some(&res.draft_id),
            ..classified
        },
    )
    .await?;
    dedupe_lock.commit().await?;
    db::log_notification(
        &ctx.db,
        message_id,
        Some(&tenant_id),
        Some(&sales_user_id),
        "crm_draft_submitted",
        "sent",
        json!({"draftId": res.draft_id, "status": res.status, "created": res.created}),
    )
    .await?;
    Ok(Outcome::DraftCreated {
        draft_id: res.draft_id,
        duplicate,
    })
}

#[cfg(test)]
mod tests {
    use super::has_verification_code;

    #[test]
    fn verification_code_detection() {
        assert!(has_verification_code("verify LCM-123456 please"));
        assert!(has_verification_code("lcm 654321"));
        assert!(!has_verification_code("LCM-12345"));
        assert!(!has_verification_code("Please quote 2x40HC"));
    }
}
