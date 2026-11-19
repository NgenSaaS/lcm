//! Enquiry-draft automation domain (ADR-0003): extracted freight data model, identifier
//! normalisation, approval policy resolution (Sales member > Branch > Global), deterministic
//! auto-approval eligibility, and the single `approve_draft` path used by both manual approval and
//! the auto-approval worker.
//!
//! AI never approves anything: the extraction model only fills `ExtractedEnquiry`; every approval
//! decision below is a pure, testable business rule evaluated by the backend.

use anyhow::{bail, Context, Result};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use sqlx::{PgPool, Postgres, Transaction};
use std::collections::HashSet;

// ── Lifecycle vocabulary ─────────────────────────────────────────────────────────────────────────

pub mod status {
    pub const PENDING_REVIEW: &str = "PENDING_REVIEW";
    pub const NEEDS_CLARIFICATION: &str = "NEEDS_CLARIFICATION";
    pub const APPROVED: &str = "APPROVED";
    pub const AUTO_APPROVED: &str = "AUTO_APPROVED";
    pub const REJECTED: &str = "REJECTED";
    pub const DUPLICATE: &str = "DUPLICATE";
}

/// Statuses a person can still act on (edit, approve, reject, park). `DUPLICATE` is included: a
/// suspected duplicate is shown to the reviewer to confirm — reject the copy, or approve it when the
/// match was wrong. Automatic approval stays limited to `PENDING_REVIEW` (`evaluate_eligibility`).
pub fn is_reviewable(draft_status: &str) -> bool {
    matches!(
        draft_status,
        status::PENDING_REVIEW | status::NEEDS_CLARIFICATION | status::DUPLICATE
    )
}

/// Message classifications produced by the lead-ingest classifier.
pub const CLASSIFICATIONS: &[&str] = &[
    "NEW_FREIGHT_ENQUIRY",
    "NEW_SALES_LEAD",
    "QUOTATION_REQUEST",
    "EXISTING_ENQUIRY_FOLLOW_UP",
    "RATE_NEGOTIATION",
    "SHIPMENT_STATUS_REQUEST",
    "BOOKING_CONFIRMATION",
    "GENERAL_COMMUNICATION",
    "SPAM_IRRELEVANT",
];

/// Classifications that may create a new enquiry draft at all.
pub const DRAFT_CREATING: &[&str] = &["NEW_FREIGHT_ENQUIRY", "NEW_SALES_LEAD", "QUOTATION_REQUEST"];

// ── Extracted freight data ───────────────────────────────────────────────────────────────────────

/// Structured freight information extracted from a message. Every field is optional: values the
/// sender did not state stay `None` (never guessed).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct ExtractedEnquiry {
    pub company_name: Option<String>,
    pub contact_name: Option<String>,
    pub contact_email: Option<String>,
    pub contact_phone: Option<String>,
    /// import | export | domestic
    pub direction: Option<String>,
    pub origin: Option<String>,
    pub origin_country: Option<String>,
    pub destination: Option<String>,
    pub destination_country: Option<String>,
    pub pol: Option<String>,
    pub pod: Option<String>,
    /// air | sea | road | multimodal
    pub transport_mode: Option<String>,
    /// FCL | LCL | FTL | LTL | Break-bulk | Charter ...
    pub load_type: Option<String>,
    pub container_type: Option<String>,
    pub container_quantity: Option<i32>,
    pub commodity: Option<String>,
    pub gross_weight_kg: Option<f64>,
    pub volume_cbm: Option<f64>,
    pub packages: Option<i32>,
    pub dimensions: Option<String>,
    pub incoterms: Option<String>,
    pub cargo_ready_date: Option<String>,
    pub shipment_date: Option<String>,
    pub required_services: Vec<String>,
    pub target_rate: Option<f64>,
    pub currency: Option<String>,
    pub quotation_deadline: Option<String>,
    pub special_instructions: Option<String>,
    /// One-line human summary of the request (for the inbox list).
    pub summary: Option<String>,
}

fn present(s: &Option<String>) -> bool {
    s.as_deref().is_some_and(|v| !v.trim().is_empty())
}

impl ExtractedEnquiry {
    /// Mandatory fields for a quotable freight enquiry. Returned names are stable API values.
    pub fn missing_mandatory(&self) -> Vec<String> {
        let mut missing = Vec::new();
        if !present(&self.origin) && !present(&self.pol) {
            missing.push("origin".to_string());
        }
        if !present(&self.destination) && !present(&self.pod) {
            missing.push("destination".to_string());
        }
        if !present(&self.transport_mode) {
            missing.push("transportMode".to_string());
        }
        if !present(&self.commodity) {
            missing.push("commodity".to_string());
        }
        let has_quantity = self.gross_weight_kg.is_some()
            || self.volume_cbm.is_some()
            || self.container_quantity.is_some()
            || self.packages.is_some();
        if !has_quantity {
            missing.push("cargoQuantity".to_string());
        }
        missing
    }
}

// ── Identifier normalisation ─────────────────────────────────────────────────────────────────────

/// Normalise a communication identifier so registration and lookup agree.
/// `email` → trimmed lower-case address; `phone`/`whatsapp`/`sms` → `+<digits>` (E.164 style).
/// Display names such as `"Priya" <priya@x.com>` are stripped — the name is never trusted.
pub fn normalize_identifier(kind: &str, raw: &str) -> Option<String> {
    let raw = raw.trim();
    if raw.is_empty() {
        return None;
    }
    match kind {
        "email" => {
            let addr = match (raw.rfind('<'), raw.rfind('>')) {
                (Some(a), Some(b)) if b > a => &raw[a + 1..b],
                _ => raw,
            };
            let addr = addr.trim().trim_matches('"').to_lowercase();
            let (local, domain) = addr.split_once('@')?;
            if local.is_empty() || !domain.contains('.') || addr.contains(char::is_whitespace) {
                return None;
            }
            Some(addr)
        }
        "phone" | "whatsapp" | "sms" => {
            let raw = raw.trim_start_matches("whatsapp:");
            let digits: String = raw.chars().filter(|c| c.is_ascii_digit()).collect();
            let digits = digits.trim_start_matches("00").to_string();
            if !(8..=15).contains(&digits.len()) {
                return None;
            }
            Some(format!("+{digits}"))
        }
        _ => None,
    }
}

// ── Policy ───────────────────────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PolicyScope {
    Global,
    Branch,
    User,
    /// No policy row configured: auto-approval disabled.
    Default,
}

#[derive(Debug, Clone, Serialize)]
pub struct EffectivePolicy {
    pub policy_id: Option<String>,
    pub scope: PolicyScope,
    pub enabled: bool,
    pub pending_threshold: i32,
    pub min_confidence: f64,
    pub require_mandatory_fields: bool,
    pub eligible_categories: Vec<String>,
    pub grace_period_minutes: i32,
    pub max_batch_size: i32,
    pub max_approvals_per_run: i32,
    pub max_retries: i32,
}

impl EffectivePolicy {
    pub fn disabled() -> Self {
        Self {
            policy_id: None,
            scope: PolicyScope::Default,
            enabled: false,
            pending_threshold: 10,
            min_confidence: 0.85,
            require_mandatory_fields: true,
            eligible_categories: vec!["NEW_FREIGHT_ENQUIRY".into(), "QUOTATION_REQUEST".into()],
            grace_period_minutes: 15,
            max_batch_size: 25,
            max_approvals_per_run: 50,
            max_retries: 3,
        }
    }
}

type PolicyRow = (
    String,
    String,
    bool,
    i32,
    f64,
    bool,
    Vec<String>,
    i32,
    i32,
    i32,
    i32,
);

/// Resolve the effective policy with precedence Sales member > Branch > Global.
pub async fn load_effective_policy(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    user_id: &str,
    branch_id: Option<&str>,
) -> Result<EffectivePolicy> {
    let rows: Vec<PolicyRow> = sqlx::query_as(
        r#"SELECT id, scope, enabled, pending_threshold, min_confidence::float8,
                  require_mandatory_fields, eligible_categories, grace_period_minutes,
                  max_batch_size, max_approvals_per_run, max_retries
           FROM auto_approval_policies
           WHERE tenant_id = $1
             AND (scope = 'global'
                  OR (scope = 'branch' AND branch_id = $3)
                  OR (scope = 'user' AND user_id = $2))"#,
    )
    .bind(tenant_id)
    .bind(user_id)
    .bind(branch_id)
    .fetch_all(&mut **tx)
    .await
    .context("load auto-approval policies")?;
    Ok(pick_policy(rows))
}

fn pick_policy(rows: Vec<PolicyRow>) -> EffectivePolicy {
    let rank = |scope: &str| match scope {
        "user" => 3,
        "branch" => 2,
        "global" => 1,
        _ => 0,
    };
    let Some(r) = rows.into_iter().max_by_key(|r| rank(&r.1)) else {
        return EffectivePolicy::disabled();
    };
    EffectivePolicy {
        scope: match r.1.as_str() {
            "user" => PolicyScope::User,
            "branch" => PolicyScope::Branch,
            _ => PolicyScope::Global,
        },
        policy_id: Some(r.0),
        enabled: r.2,
        pending_threshold: r.3,
        min_confidence: r.4,
        require_mandatory_fields: r.5,
        eligible_categories: r.6,
        grace_period_minutes: r.7,
        max_batch_size: r.8,
        max_approvals_per_run: r.9,
        max_retries: r.10,
    }
}

/// The threshold condition is strictly greater-than: 11 pending with threshold 10 triggers,
/// 10 pending with threshold 10 does not.
pub fn threshold_exceeded(pending_eligible: usize, threshold: i32) -> bool {
    pending_eligible as i64 > i64::from(threshold.max(0))
}

/// How many drafts one run approves: enough to bring the eligible backlog back down to the
/// threshold, capped by `max_approvals_per_run`. Oldest drafts are approved first.
pub fn approvals_for_run(pending_eligible: usize, policy: &EffectivePolicy) -> usize {
    if !policy.enabled || !threshold_exceeded(pending_eligible, policy.pending_threshold) {
        return 0;
    }
    let excess = pending_eligible - policy.pending_threshold.max(0) as usize;
    excess.min(policy.max_approvals_per_run.max(0) as usize)
}

// ── Eligibility ──────────────────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone)]
pub struct DraftForApproval {
    pub id: String,
    pub tenant_id: String,
    pub status: String,
    pub sales_user_id: Option<String>,
    pub client_id: Option<String>,
    pub classification: Option<String>,
    pub confidence: Option<f64>,
    pub missing_fields: Vec<String>,
    pub duplicate_of_draft_id: Option<String>,
    pub manual_touch: bool,
    pub created_at: DateTime<Utc>,
    pub version: i32,
    pub channel: Option<String>,
    pub extracted: Option<Value>,
    pub proposed: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SkipReason {
    NotPending,
    ManualActionTaken,
    WithinGracePeriod,
    IneligibleCategory,
    LowConfidence,
    MissingMandatoryFields,
    Duplicate,
    ClientInactive,
    SalesMemberInvalid,
}

/// Facts that come from CRM master data rather than the draft itself.
#[derive(Debug, Clone, Copy)]
pub struct MasterDataChecks {
    pub client_active: bool,
    pub sales_member_valid: bool,
}

/// Deterministic auto-approval eligibility (safeguards 1–8 of the mandate).
pub fn evaluate_eligibility(
    draft: &DraftForApproval,
    policy: &EffectivePolicy,
    master: MasterDataChecks,
    now: DateTime<Utc>,
) -> Result<(), SkipReason> {
    if draft.status != status::PENDING_REVIEW {
        return Err(SkipReason::NotPending);
    }
    if draft.manual_touch {
        return Err(SkipReason::ManualActionTaken);
    }
    if draft.duplicate_of_draft_id.is_some() {
        return Err(SkipReason::Duplicate);
    }
    let category_ok = draft
        .classification
        .as_deref()
        .is_some_and(|c| policy.eligible_categories.iter().any(|e| e == c));
    if !category_ok {
        return Err(SkipReason::IneligibleCategory);
    }
    if draft.confidence.unwrap_or(0.0) < policy.min_confidence {
        return Err(SkipReason::LowConfidence);
    }
    if policy.require_mandatory_fields && !draft.missing_fields.is_empty() {
        return Err(SkipReason::MissingMandatoryFields);
    }
    if !master.client_active {
        return Err(SkipReason::ClientInactive);
    }
    if !master.sales_member_valid {
        return Err(SkipReason::SalesMemberInvalid);
    }
    if now - draft.created_at < Duration::minutes(i64::from(policy.grace_period_minutes.max(0))) {
        return Err(SkipReason::WithinGracePeriod);
    }
    Ok(())
}

// ── Draft → enquiry mapping ──────────────────────────────────────────────────────────────────────

/// Valid lookup codes (enquiries has FKs to these tables). Values the extractor produced that are
/// not valid codes are kept as free text in remarks instead of failing the insert.
#[derive(Debug, Default, Clone)]
pub struct LookupCodes {
    pub service_types: HashSet<String>,
    pub shipment_types: HashSet<String>,
    pub mode_types: HashSet<String>,
    pub incoterms: HashSet<String>,
    pub container_types: HashSet<String>,
    pub currencies: HashSet<String>,
    pub countries: HashSet<String>,
    pub enquiry_sources: HashSet<String>,
}

impl LookupCodes {
    pub async fn load(tx: &mut Transaction<'_, Postgres>) -> Result<Self> {
        async fn codes(tx: &mut Transaction<'_, Postgres>, table: &str) -> Result<HashSet<String>> {
            // `table` is one of the constants below, never user input.
            let rows: Vec<String> = sqlx::query_scalar(&format!("SELECT code FROM {table}"))
                .fetch_all(&mut **tx)
                .await
                .with_context(|| format!("load {table}"))?;
            Ok(rows.into_iter().collect())
        }
        Ok(Self {
            service_types: codes(tx, "lk_service_type").await?,
            shipment_types: codes(tx, "lk_shipment_type").await?,
            mode_types: codes(tx, "lk_mode_type").await?,
            incoterms: codes(tx, "lk_incoterm").await?,
            container_types: codes(tx, "lk_sea_container_type").await?,
            currencies: codes(tx, "lk_currency").await?,
            countries: codes(tx, "lk_country").await?,
            enquiry_sources: codes(tx, "lk_enquiry_source").await?,
        })
    }
}

fn code_in(set: &HashSet<String>, raw: &Option<String>) -> Option<String> {
    let v = raw.as_deref()?.trim();
    set.iter().find(|c| c.eq_ignore_ascii_case(v)).cloned()
}

/// Build the CRM `EnquiryWrite` body from extracted data. Pure function (unit tested).
pub fn enquiry_body_from_extracted(
    x: &ExtractedEnquiry,
    client_id: &str,
    sales_user_id: &str,
    channel: &str,
    codes: &LookupCodes,
) -> Value {
    let mut b = Map::new();
    let mut notes: Vec<String> = Vec::new();
    let mut put = |k: &str, v: Option<Value>| {
        if let Some(v) = v {
            b.insert(k.to_string(), v);
        }
    };
    let txt = |o: &Option<String>| {
        o.as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| json!(s))
    };

    put("clientId", Some(json!(client_id)));
    put("assignedSalesUserId", Some(json!(sales_user_id)));
    put("status", Some(json!("New")));
    put("salesChannel", Some(json!(channel)));
    let source = if channel == "email" { "email" } else { "other" };
    if codes.enquiry_sources.contains(source) {
        put("source", Some(json!(source)));
    }

    match code_in(&codes.service_types, &x.transport_mode) {
        Some(c) => put("serviceType", Some(json!(c))),
        None if present(&x.transport_mode) => notes.push(format!(
            "Mode: {}",
            x.transport_mode.as_deref().unwrap_or("")
        )),
        None => {}
    }
    put(
        "shipmentType",
        code_in(&codes.shipment_types, &x.direction).map(|c| json!(c)),
    );
    match code_in(&codes.mode_types, &x.load_type) {
        Some(c) => put("modeType", Some(json!(c))),
        None if present(&x.load_type) => notes.push(format!(
            "Load type: {}",
            x.load_type.as_deref().unwrap_or("")
        )),
        None => {}
    }
    match code_in(&codes.incoterms, &x.incoterms) {
        Some(c) => put("incoterms", Some(json!(c))),
        None if present(&x.incoterms) => notes.push(format!(
            "Incoterms: {}",
            x.incoterms.as_deref().unwrap_or("")
        )),
        None => {}
    }
    put("originCity", txt(&x.origin));
    put("destCity", txt(&x.destination));
    put(
        "originCountry",
        code_in(&codes.countries, &x.origin_country).map(|c| json!(c)),
    );
    put(
        "destCountry",
        code_in(&codes.countries, &x.destination_country).map(|c| json!(c)),
    );
    put("routePolText", txt(&x.pol));
    put("routePodText", txt(&x.pod));
    put("commodityDescription", txt(&x.commodity));
    put("grossWeightKg", x.gross_weight_kg.map(|v| json!(v)));
    put("volumeCbm", x.volume_cbm.map(|v| json!(v)));
    put("numPackages", x.packages.map(|v| json!(v)));
    put("dimensionsDescription", txt(&x.dimensions));
    match code_in(&codes.container_types, &x.container_type) {
        Some(c) => put("seaContainerType", Some(json!(c))),
        None if present(&x.container_type) => notes.push(format!(
            "Container: {}",
            x.container_type.as_deref().unwrap_or("")
        )),
        None => {}
    }
    put("seaContainerCount", x.container_quantity.map(|v| json!(v)));
    put("readyDate", txt(&x.cargo_ready_date));
    put("cargoReadiness", txt(&x.cargo_ready_date));
    put("requiredSchedule", txt(&x.shipment_date));
    put("deadlineSla", txt(&x.quotation_deadline));
    put("targetBudget", x.target_rate.map(|v| json!(v)));
    match code_in(&codes.currencies, &x.currency) {
        Some(c) => put("currency", Some(json!(c))),
        None if present(&x.currency) => {
            notes.push(format!("Currency: {}", x.currency.as_deref().unwrap_or("")))
        }
        None => {}
    }
    put("specialHandling", txt(&x.special_instructions));
    put("contactPerson", txt(&x.contact_name));
    put("contactEmail", txt(&x.contact_email));
    put("contactPhone", txt(&x.contact_phone));
    put("customerCompanyName", txt(&x.company_name));

    let mut remarks = Vec::new();
    if let Some(s) = x.summary.as_deref().filter(|s| !s.trim().is_empty()) {
        remarks.push(s.trim().to_string());
    }
    if !x.required_services.is_empty() {
        remarks.push(format!("Services: {}", x.required_services.join(", ")));
    }
    remarks.extend(notes);
    remarks.push(format!("Created from an inbound {channel} message."));
    b.insert("enquiryRemarks".into(), json!(remarks.join("\n")));
    Value::Object(b)
}

// ── Approval (single write path) ─────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ApprovalMode {
    Manual { user_id: String },
    Auto { run_id: String },
}

#[derive(Debug, Clone, PartialEq)]
pub enum ApproveOutcome {
    Approved {
        enquiry_id: String,
    },
    /// Draft changed under us (already approved/rejected/edited, or a stale version).
    Conflict {
        current_status: String,
    },
    NotFound,
    /// Auto mode only: the draft no longer passes the safeguards at lock time.
    Skipped(SkipReason),
}

type DraftRow = (
    String,
    String,
    String,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<f64>,
    Vec<String>,
    Option<String>,
    bool,
    DateTime<Utc>,
    i32,
    Option<String>,
    Option<Value>,
    Option<Value>,
);

pub(crate) async fn lock_draft(
    tx: &mut Transaction<'_, Postgres>,
    draft_id: &str,
) -> Result<Option<DraftForApproval>> {
    let row: Option<DraftRow> = sqlx::query_as(
        r#"SELECT id, tenant_id, status, sales_user_id, client_id, classification,
                  confidence::float8, missing_fields, duplicate_of_draft_id, manual_touch,
                  created_at, version, channel, extracted_json, proposed_json
           FROM enquiry_drafts WHERE id = $1 FOR UPDATE"#,
    )
    .bind(draft_id)
    .fetch_optional(&mut **tx)
    .await
    .context("lock draft")?;
    Ok(row.map(|r| DraftForApproval {
        id: r.0,
        tenant_id: r.1,
        status: r.2,
        sales_user_id: r.3,
        client_id: r.4,
        classification: r.5,
        confidence: r.6,
        missing_fields: r.7,
        duplicate_of_draft_id: r.8,
        manual_touch: r.9,
        created_at: r.10,
        version: r.11,
        channel: r.12,
        extracted: r.13,
        proposed: r.14,
    }))
}

/// Master-data safeguards evaluated inside the same transaction as the approval.
pub async fn master_data_checks(
    tx: &mut Transaction<'_, Postgres>,
    draft: &DraftForApproval,
) -> Result<MasterDataChecks> {
    let client_active = match draft.client_id.as_deref() {
        Some(cid) => sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT 1 FROM clients WHERE id = $1 AND COALESCE(status, 'Active') ILIKE 'active')",
        )
        .bind(cid)
        .fetch_one(&mut **tx)
        .await?,
        None => false,
    };
    let sales_member_valid = match draft.sales_user_id.as_deref() {
        Some(uid) => sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT 1 FROM users WHERE id = $1 AND role IN ('sales', 'admin', 'boss', 'pricing'))",
        )
        .bind(uid)
        .fetch_one(&mut **tx)
        .await?,
        None => false,
    };
    Ok(MasterDataChecks {
        client_active,
        sales_member_valid,
    })
}

#[allow(clippy::too_many_arguments)]
pub async fn record_draft_event(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    draft_id: &str,
    action: &str,
    from: Option<&str>,
    to: Option<&str>,
    actor_user_id: Option<&str>,
    actor_kind: &str,
    detail: Value,
) -> Result<()> {
    sqlx::query(
        r#"INSERT INTO enquiry_draft_events
             (id, tenant_id, draft_id, action, from_status, to_status, actor_user_id, actor_kind, detail)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)"#,
    )
    .bind(format!("ede_{}", uuid::Uuid::new_v4().simple()))
    .bind(tenant_id)
    .bind(draft_id)
    .bind(action)
    .bind(from)
    .bind(to)
    .bind(actor_user_id)
    .bind(actor_kind)
    .bind(detail)
    .execute(&mut **tx)
    .await
    .context("record draft event")?;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub async fn notify_user(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    user_id: &str,
    kind: &str,
    title: &str,
    body: &str,
    link: Option<&str>,
    ref_type: Option<&str>,
    ref_id: Option<&str>,
) -> Result<()> {
    sqlx::query(
        r#"INSERT INTO user_notifications (id, tenant_id, user_id, kind, title, body, link, ref_type, ref_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)"#,
    )
    .bind(format!("ntf_{}", uuid::Uuid::new_v4().simple()))
    .bind(tenant_id)
    .bind(user_id)
    .bind(kind)
    .bind(title)
    .bind(body)
    .bind(link)
    .bind(ref_type)
    .bind(ref_id)
    .execute(&mut **tx)
    .await
    .context("insert notification")?;
    Ok(())
}

/// Approve a draft: create the enquiry through `create_enquiry` (the same path as the UI) and move
/// the draft to APPROVED / AUTO_APPROVED, all inside the caller's tenant transaction.
///
/// * Manual: allowed from PENDING_REVIEW, NEEDS_CLARIFICATION or DUPLICATE; `expected_version` (optimistic
///   lock from the UI) must match when given. `overrides` are reviewer edits merged on top.
/// * Auto: re-evaluates every safeguard under the row lock — a draft a human touched, rejected or
///   that changed since the worker listed it is never approved.
pub async fn approve_draft(
    tx: &mut Transaction<'_, Postgres>,
    draft_id: &str,
    mode: &ApprovalMode,
    expected_version: Option<i32>,
    overrides: Option<&ExtractedEnquiry>,
    client_override: Option<&str>,
    policy: Option<&EffectivePolicy>,
) -> Result<ApproveOutcome> {
    let Some(draft) = lock_draft(tx, draft_id).await? else {
        return Ok(ApproveOutcome::NotFound);
    };
    let tenant_id = draft.tenant_id.clone();

    match mode {
        ApprovalMode::Manual { .. } => {
            if !is_reviewable(&draft.status) {
                return Ok(ApproveOutcome::Conflict {
                    current_status: draft.status,
                });
            }
            if expected_version.is_some_and(|v| v != draft.version) {
                return Ok(ApproveOutcome::Conflict {
                    current_status: draft.status,
                });
            }
        }
        ApprovalMode::Auto { .. } => {
            let Some(policy) = policy else {
                bail!("auto approval requires a policy");
            };
            let master = master_data_checks(tx, &draft).await?;
            if let Err(reason) = evaluate_eligibility(&draft, policy, master, Utc::now()) {
                return Ok(ApproveOutcome::Skipped(reason));
            }
            if expected_version.is_some_and(|v| v != draft.version) {
                return Ok(ApproveOutcome::Conflict {
                    current_status: draft.status,
                });
            }
        }
    }

    let extracted: ExtractedEnquiry = match overrides {
        Some(o) => o.clone(),
        None => draft
            .extracted
            .clone()
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default(),
    };
    let client_id = client_override
        .map(str::to_string)
        .or_else(|| draft.client_id.clone());
    let Some(client_id) = client_id else {
        bail!("draft has no client — choose a client before approving");
    };
    // Client must belong to the tenant (RLS also enforces this inside a tenant transaction).
    let owned: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM clients WHERE id = $1 AND tenant_id = $2)")
            .bind(&client_id)
            .bind(&tenant_id)
            .fetch_one(&mut **tx)
            .await?;
    if !owned {
        bail!("client does not belong to this workspace");
    }
    let sales_user = draft
        .sales_user_id
        .clone()
        .or_else(|| match mode {
            ApprovalMode::Manual { user_id } => Some(user_id.clone()),
            ApprovalMode::Auto { .. } => None,
        })
        .context("draft has no sales owner")?;

    let codes = LookupCodes::load(tx).await?;
    let channel = draft.channel.clone().unwrap_or_else(|| "email".into());
    let mut body =
        enquiry_body_from_extracted(&extracted, &client_id, &sales_user, &channel, &codes);
    // Legacy drafts (pre-ADR-0003) only have proposed_json notes.
    if draft.extracted.is_none() {
        if let Some(n) = draft
            .proposed
            .as_ref()
            .and_then(|p| p.get("notes").or_else(|| p.get("subject")))
            .and_then(|v| v.as_str())
        {
            body["enquiryRemarks"] = json!(n);
        }
    }
    let enquiry_id = crate::create_enquiry(tx, &tenant_id, &body).await?;

    let (to_status, approval_mode, actor_user, actor_kind) = match mode {
        ApprovalMode::Manual { user_id } => {
            (status::APPROVED, "manual", Some(user_id.as_str()), "user")
        }
        ApprovalMode::Auto { .. } => (status::AUTO_APPROVED, "auto", None, "system"),
    };
    sqlx::query(
        r#"UPDATE enquiry_drafts
           SET status = $2, enquiry_id = $3, approved_at = NOW(), approval_mode = $4,
               reviewed_by_user_id = COALESCE($5, reviewed_by_user_id),
               reviewed_at = CASE WHEN $5 IS NULL THEN reviewed_at ELSE NOW() END,
               client_id = $6,
               extracted_json = COALESCE($7, extracted_json),
               manual_touch = manual_touch OR $5 IS NOT NULL,
               version = version + 1, updated_at = NOW()
           WHERE id = $1"#,
    )
    .bind(draft_id)
    .bind(to_status)
    .bind(&enquiry_id)
    .bind(approval_mode)
    .bind(actor_user)
    .bind(&client_id)
    .bind(overrides.map(|o| serde_json::to_value(o).unwrap_or(Value::Null)))
    .execute(&mut **tx)
    .await
    .context("update draft status")?;

    let run_detail = match mode {
        ApprovalMode::Auto { run_id } => json!({"enquiryId": enquiry_id, "runId": run_id}),
        ApprovalMode::Manual { .. } => json!({"enquiryId": enquiry_id}),
    };
    record_draft_event(
        tx,
        &tenant_id,
        draft_id,
        if approval_mode == "auto" {
            "auto_approved"
        } else {
            "approved"
        },
        Some(&draft.status),
        Some(to_status),
        actor_user,
        actor_kind,
        run_detail,
    )
    .await?;

    if approval_mode == "auto" {
        notify_user(
            tx,
            &tenant_id,
            &sales_user,
            "draft_auto_approved",
            "Enquiry auto-approved",
            "Your pending drafts exceeded the configured threshold, so an eligible draft was approved automatically.",
            Some(&format!("/enquiries/{enquiry_id}")),
            Some("enquiry"),
            Some(&enquiry_id),
        )
        .await?;
    }
    Ok(ApproveOutcome::Approved { enquiry_id })
}

// ── Reviewer actions (reject / request clarification / edit) ─────────────────────────────────────

#[derive(Debug, Clone, PartialEq)]
pub enum TransitionOutcome {
    Done { status: String, version: i32 },
    Conflict { current_status: String },
    NotFound,
}

async fn transition(
    tx: &mut Transaction<'_, Postgres>,
    draft_id: &str,
    user_id: &str,
    expected_version: Option<i32>,
    to: &str,
    action: &str,
    detail: Value,
) -> Result<TransitionOutcome> {
    let Some(d) = lock_draft(tx, draft_id).await? else {
        return Ok(TransitionOutcome::NotFound);
    };
    let open = is_reviewable(&d.status);
    if !open || expected_version.is_some_and(|v| v != d.version) {
        return Ok(TransitionOutcome::Conflict {
            current_status: d.status,
        });
    }
    let version: i32 = sqlx::query_scalar(
        r#"UPDATE enquiry_drafts
           SET status = $2, reviewed_by_user_id = $3, reviewed_at = NOW(), manual_touch = true,
               version = version + 1, updated_at = NOW()
           WHERE id = $1 RETURNING version"#,
    )
    .bind(draft_id)
    .bind(to)
    .bind(user_id)
    .fetch_one(&mut **tx)
    .await?;
    record_draft_event(
        tx,
        &d.tenant_id,
        draft_id,
        action,
        Some(&d.status),
        Some(to),
        Some(user_id),
        "user",
        detail,
    )
    .await?;
    Ok(TransitionOutcome::Done {
        status: to.to_string(),
        version,
    })
}

/// Reject a draft. A manual rejection is final: the auto-approval worker never revisits it.
pub async fn reject_draft(
    tx: &mut Transaction<'_, Postgres>,
    draft_id: &str,
    user_id: &str,
    expected_version: Option<i32>,
    reason: Option<&str>,
) -> Result<TransitionOutcome> {
    transition(
        tx,
        draft_id,
        user_id,
        expected_version,
        status::REJECTED,
        "rejected",
        json!({ "reason": reason }),
    )
    .await
}

/// Park a draft until the client supplies missing information.
pub async fn request_clarification(
    tx: &mut Transaction<'_, Postgres>,
    draft_id: &str,
    user_id: &str,
    expected_version: Option<i32>,
    message: Option<&str>,
) -> Result<TransitionOutcome> {
    transition(
        tx,
        draft_id,
        user_id,
        expected_version,
        status::NEEDS_CLARIFICATION,
        "clarification_requested",
        json!({ "message": message }),
    )
    .await
}

/// Reviewer edits to extracted fields. Missing mandatory fields are recomputed server-side and the
/// draft is marked as manually touched (so it is no longer auto-approval eligible).
pub async fn edit_draft(
    tx: &mut Transaction<'_, Postgres>,
    draft_id: &str,
    user_id: &str,
    expected_version: Option<i32>,
    extracted: &ExtractedEnquiry,
    client_id: Option<&str>,
) -> Result<TransitionOutcome> {
    let Some(d) = lock_draft(tx, draft_id).await? else {
        return Ok(TransitionOutcome::NotFound);
    };
    let open = is_reviewable(&d.status);
    if !open || expected_version.is_some_and(|v| v != d.version) {
        return Ok(TransitionOutcome::Conflict {
            current_status: d.status,
        });
    }
    if let Some(cid) = client_id {
        let owned: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM clients WHERE id = $1 AND tenant_id = $2)",
        )
        .bind(cid)
        .bind(&d.tenant_id)
        .fetch_one(&mut **tx)
        .await?;
        if !owned {
            bail!("client does not belong to this workspace");
        }
    }
    let missing = extracted.missing_mandatory();
    let version: i32 = sqlx::query_scalar(
        r#"UPDATE enquiry_drafts
           SET extracted_json = $2, missing_fields = $3, client_id = COALESCE($4, client_id),
               manual_touch = true, version = version + 1, updated_at = NOW()
           WHERE id = $1 RETURNING version"#,
    )
    .bind(draft_id)
    .bind(serde_json::to_value(extracted)?)
    .bind(&missing)
    .bind(client_id)
    .fetch_one(&mut **tx)
    .await?;
    record_draft_event(
        tx,
        &d.tenant_id,
        draft_id,
        "edited",
        Some(&d.status),
        Some(&d.status),
        Some(user_id),
        "user",
        json!({ "missingFields": missing }),
    )
    .await?;
    Ok(TransitionOutcome::Done {
        status: d.status,
        version,
    })
}

// ── Draft creation from the lead-ingest microservice ─────────────────────────────────────────────

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewDraft {
    pub tenant_id: String,
    pub sales_user_id: String,
    pub client_id: String,
    pub contact_identifier_id: Option<String>,
    pub channel: String,
    /// lead-ingest message id — idempotency key.
    pub source_ref: String,
    pub conversation_key: Option<String>,
    pub classification: String,
    pub confidence: f64,
    #[serde(default)]
    pub field_confidence: Option<Value>,
    pub extracted: ExtractedEnquiry,
    pub duplicate_of_draft_id: Option<String>,
    pub sender_identifier: Option<String>,
    pub subject: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftCreated {
    pub draft_id: String,
    pub status: String,
    pub created: bool,
    pub missing_fields: Vec<String>,
}

/// Create (idempotently) a draft for a classified inbound message, record history and notify the
/// responsible sales member. Must run inside the draft tenant's RLS transaction.
pub async fn create_draft(
    tx: &mut Transaction<'_, Postgres>,
    d: &NewDraft,
) -> Result<DraftCreated> {
    if !DRAFT_CREATING.contains(&d.classification.as_str()) {
        bail!("classification {} does not create drafts", d.classification);
    }
    if !(0.0..=1.0).contains(&d.confidence) {
        bail!("confidence must be within 0..1");
    }
    if let Some((id, st, missing)) = sqlx::query_as::<_, (String, String, Vec<String>)>(
        "SELECT id, status, missing_fields FROM enquiry_drafts WHERE tenant_id = $1 AND source_ref = $2",
    )
    .bind(&d.tenant_id)
    .bind(&d.source_ref)
    .fetch_optional(&mut **tx)
    .await?
    {
        return Ok(DraftCreated {
            draft_id: id,
            status: st,
            created: false,
            missing_fields: missing,
        });
    }
    let (client_ok, user_ok): (bool, bool) = sqlx::query_as(
        r#"SELECT EXISTS(SELECT 1 FROM clients WHERE id = $1 AND tenant_id = $3),
                  EXISTS(SELECT 1 FROM users WHERE id = $2 AND tenant_id = $3 AND role <> 'client_portal')"#,
    )
    .bind(&d.client_id)
    .bind(&d.sales_user_id)
    .bind(&d.tenant_id)
    .fetch_one(&mut **tx)
    .await?;
    if !client_ok || !user_ok {
        bail!("client or sales member does not belong to this workspace");
    }
    let branch_id: Option<String> = sqlx::query_scalar("SELECT branch_id FROM users WHERE id = $1")
        .bind(&d.sales_user_id)
        .fetch_optional(&mut **tx)
        .await?
        .flatten();

    let missing = d.extracted.missing_mandatory();
    let draft_status = if d.duplicate_of_draft_id.is_some() {
        status::DUPLICATE
    } else {
        status::PENDING_REVIEW
    };
    let id = format!("edft_{}", uuid::Uuid::new_v4().simple());
    let proposed = json!({
        "subject": d.subject,
        "fromEmail": d.extracted.contact_email,
        "senderIdentifier": d.sender_identifier,
        "notes": d.extracted.summary,
        "channel": d.channel,
    });
    sqlx::query(
        r#"INSERT INTO enquiry_drafts
             (id, tenant_id, status, sales_user_id, branch_id, client_id, contact_identifier_id,
              channel, source_ref, conversation_key, classification, confidence, field_confidence,
              missing_fields, extracted_json, duplicate_of_draft_id, proposed_json, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,NOW(),NOW())"#,
    )
    .bind(&id)
    .bind(&d.tenant_id)
    .bind(draft_status)
    .bind(&d.sales_user_id)
    .bind(&branch_id)
    .bind(&d.client_id)
    .bind(&d.contact_identifier_id)
    .bind(&d.channel)
    .bind(&d.source_ref)
    .bind(&d.conversation_key)
    .bind(&d.classification)
    .bind(d.confidence)
    .bind(&d.field_confidence)
    .bind(&missing)
    .bind(serde_json::to_value(&d.extracted)?)
    .bind(&d.duplicate_of_draft_id)
    .bind(&proposed)
    .execute(&mut **tx)
    .await
    .context("insert enquiry draft")?;

    record_draft_event(
        tx,
        &d.tenant_id,
        &id,
        if draft_status == status::DUPLICATE {
            "duplicate"
        } else {
            "created"
        },
        None,
        Some(draft_status),
        None,
        "service",
        json!({
            "sourceRef": d.source_ref,
            "classification": d.classification,
            "confidence": d.confidence,
            "missingFields": missing,
        }),
    )
    .await?;

    if draft_status == status::PENDING_REVIEW {
        let title = match d.extracted.summary.as_deref() {
            Some(s) if !s.trim().is_empty() => format!("New enquiry draft: {}", s.trim()),
            _ => "New enquiry draft from a client message".to_string(),
        };
        let via = channel_label(&d.channel);
        let body = if missing.is_empty() {
            format!("Received via {via}. Ready for review.")
        } else {
            let names: Vec<&str> = missing.iter().map(|m| field_label(m)).collect();
            format!("Received via {via}. Missing: {}.", names.join(", "))
        };
        let title: String = title.chars().take(250).collect();
        notify_user(
            tx,
            &d.tenant_id,
            &d.sales_user_id,
            "draft_created",
            &title,
            &body,
            Some(&format!("/automation/inbox?draft={id}")),
            Some("enquiry_draft"),
            Some(&id),
        )
        .await?;
        // E-mail notification is delivered asynchronously from the outbox.
        let email: Option<String> = sqlx::query_scalar("SELECT email FROM users WHERE id = $1")
            .bind(&d.sales_user_id)
            .fetch_optional(&mut **tx)
            .await?;
        if let Some(to) = email.filter(|e| e.contains('@')) {
            sqlx::query(
                r#"INSERT INTO notification_outbox (id, tenant_id, channel, template_code, to_address, payload_json)
                   VALUES ($1,$2,'email','enquiry_draft_created',$3,$4)"#,
            )
            .bind(format!("nob_{}", uuid::Uuid::new_v4().simple()))
            .bind(&d.tenant_id)
            .bind(&to)
            .bind(json!({"draftId": id, "title": title, "body": body}))
            .execute(&mut **tx)
            .await?;
        }
    }
    Ok(DraftCreated {
        draft_id: id,
        status: draft_status.to_string(),
        created: true,
        missing_fields: missing,
    })
}

// ── Auto-approval run ────────────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize)]
pub struct RunReport {
    pub run_id: String,
    pub tenant_id: String,
    pub sales_user_id: String,
    pub policy_scope: PolicyScope,
    pub pending_eligible: usize,
    pub threshold: i32,
    pub approved: Vec<String>,
    pub skipped: Vec<(String, SkipReason)>,
    pub triggered: bool,
}

/// Evaluate and (if the threshold is exceeded) auto-approve drafts for one sales member.
///
/// Concurrency: a transaction-scoped advisory lock per (tenant, user) serialises runs for the same
/// member across worker replicas; drafts are listed `FOR UPDATE SKIP LOCKED` so a reviewer working
/// on a draft right now is never blocked or overridden; each approval runs in a savepoint so one
/// failing draft does not undo the others. Must be called on an RLS tenant transaction.
pub async fn run_for_member(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    sales_user_id: &str,
) -> Result<RunReport> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1, 42))")
        .bind(format!("auto-approve:{tenant_id}:{sales_user_id}"))
        .execute(&mut **tx)
        .await?;

    let branch_id: Option<String> = sqlx::query_scalar("SELECT branch_id FROM users WHERE id = $1")
        .bind(sales_user_id)
        .fetch_optional(&mut **tx)
        .await?
        .flatten();
    let policy = load_effective_policy(tx, tenant_id, sales_user_id, branch_id.as_deref()).await?;
    let run_id = format!("aar_{}", uuid::Uuid::new_v4().simple());

    let ids: Vec<String> = sqlx::query_scalar(
        r#"SELECT id FROM enquiry_drafts
           WHERE sales_user_id = $1 AND status = 'PENDING_REVIEW'
           ORDER BY created_at ASC, id ASC
           FOR UPDATE SKIP LOCKED"#,
    )
    .bind(sales_user_id)
    .fetch_all(&mut **tx)
    .await?;

    let now = Utc::now();
    let mut eligible = Vec::new();
    let mut skipped = Vec::new();
    for id in ids {
        let Some(d) = lock_draft(tx, &id).await? else {
            continue;
        };
        let master = master_data_checks(tx, &d).await?;
        match evaluate_eligibility(&d, &policy, master, now) {
            Ok(()) => eligible.push((d.id.clone(), d.version)),
            Err(r) => skipped.push((d.id.clone(), r)),
        }
    }

    let to_approve = approvals_for_run(eligible.len(), &policy);
    let triggered = policy.enabled && threshold_exceeded(eligible.len(), policy.pending_threshold);
    let mut approved = Vec::new();
    let batch = policy.max_batch_size.max(1) as usize;
    for chunk in eligible
        .iter()
        .take(to_approve)
        .collect::<Vec<_>>()
        .chunks(batch)
    {
        for (id, version) in chunk {
            let mut sp = sqlx::Acquire::begin(&mut **tx).await?;
            let mode = ApprovalMode::Auto {
                run_id: run_id.clone(),
            };
            match approve_draft(
                &mut sp,
                id,
                &mode,
                Some(*version),
                None,
                None,
                Some(&policy),
            )
            .await
            {
                Ok(ApproveOutcome::Approved { .. }) => {
                    sp.commit().await?;
                    approved.push(id.clone());
                }
                Ok(ApproveOutcome::Skipped(r)) => {
                    sp.rollback().await?;
                    skipped.push((id.clone(), r));
                }
                Ok(_) => {
                    sp.rollback().await?;
                    skipped.push((id.clone(), SkipReason::NotPending));
                }
                Err(e) => {
                    sp.rollback().await?;
                    tracing::warn!(draft_id = %id, error = %format!("{e:#}"), "auto-approve failed");
                    skipped.push((id.clone(), SkipReason::NotPending));
                }
            }
        }
    }

    sqlx::query(
        r#"INSERT INTO auto_approval_runs
             (id, tenant_id, sales_user_id, policy_id, policy_scope, pending_eligible, threshold,
              approved_count, skipped, status, finished_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW())"#,
    )
    .bind(&run_id)
    .bind(tenant_id)
    .bind(sales_user_id)
    .bind(&policy.policy_id)
    .bind(match policy.scope {
        PolicyScope::User => "user",
        PolicyScope::Branch => "branch",
        PolicyScope::Global => "global",
        PolicyScope::Default => "default",
    })
    .bind(eligible.len() as i32)
    .bind(policy.pending_threshold)
    .bind(approved.len() as i32)
    .bind(json!(skipped
        .iter()
        .map(|(id, r)| json!({"draftId": id, "reason": r}))
        .collect::<Vec<_>>()))
    .bind(if triggered {
        "completed"
    } else {
        "not_triggered"
    })
    .execute(&mut **tx)
    .await?;

    Ok(RunReport {
        run_id,
        tenant_id: tenant_id.to_string(),
        sales_user_id: sales_user_id.to_string(),
        policy_scope: policy.scope,
        pending_eligible: eligible.len(),
        threshold: policy.pending_threshold,
        approved,
        skipped,
        triggered,
    })
}

/// Sales members with pending drafts across all tenants (worker discovery; runs on the
/// connection role, outside any tenant transaction).
pub async fn members_with_pending_drafts(pool: &PgPool) -> Result<Vec<(String, String)>> {
    let rows: Vec<(String, String)> = sqlx::query_as(
        r#"SELECT DISTINCT d.tenant_id, d.sales_user_id
           FROM enquiry_drafts d
           JOIN auto_approval_policies p ON p.tenant_id = d.tenant_id AND p.enabled
           WHERE d.status = 'PENDING_REVIEW' AND d.sales_user_id IS NOT NULL"#,
    )
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn policy(threshold: i32) -> EffectivePolicy {
        EffectivePolicy {
            enabled: true,
            pending_threshold: threshold,
            min_confidence: 0.8,
            ..EffectivePolicy::disabled()
        }
    }

    fn draft() -> DraftForApproval {
        DraftForApproval {
            id: "d1".into(),
            tenant_id: "t".into(),
            status: status::PENDING_REVIEW.into(),
            sales_user_id: Some("u".into()),
            client_id: Some("c".into()),
            classification: Some("NEW_FREIGHT_ENQUIRY".into()),
            confidence: Some(0.9),
            missing_fields: vec![],
            duplicate_of_draft_id: None,
            manual_touch: false,
            created_at: Utc::now() - Duration::minutes(30),
            version: 1,
            channel: Some("email".into()),
            extracted: None,
            proposed: None,
        }
    }

    const OK: MasterDataChecks = MasterDataChecks {
        client_active: true,
        sales_member_valid: true,
    };

    #[test]
    fn threshold_is_strictly_greater_than() {
        assert!(!threshold_exceeded(10, 10));
        assert!(threshold_exceeded(11, 10));
        assert!(!threshold_exceeded(0, 0));
        assert!(threshold_exceeded(1, 0));
    }

    #[test]
    fn john_example_eleven_over_ten_approves_one() {
        let p = policy(10);
        assert_eq!(approvals_for_run(11, &p), 1);
        assert_eq!(approvals_for_run(10, &p), 0);
        assert_eq!(approvals_for_run(25, &p), 15);
        let capped = EffectivePolicy {
            max_approvals_per_run: 5,
            ..policy(10)
        };
        assert_eq!(approvals_for_run(25, &capped), 5);
        let off = EffectivePolicy {
            enabled: false,
            ..policy(10)
        };
        assert_eq!(approvals_for_run(25, &off), 0);
    }

    #[test]
    fn policy_precedence_member_over_branch_over_global() {
        let row = |id: &str, scope: &str, t: i32| -> PolicyRow {
            (
                id.into(),
                scope.into(),
                true,
                t,
                0.9,
                true,
                vec!["NEW_FREIGHT_ENQUIRY".into()],
                15,
                25,
                50,
                3,
            )
        };
        let p = pick_policy(vec![
            row("g", "global", 10),
            row("u", "user", 3),
            row("b", "branch", 5),
        ]);
        assert_eq!((p.scope, p.pending_threshold), (PolicyScope::User, 3));
        let p = pick_policy(vec![row("g", "global", 10), row("b", "branch", 5)]);
        assert_eq!((p.scope, p.pending_threshold), (PolicyScope::Branch, 5));
        let p = pick_policy(vec![row("g", "global", 10)]);
        assert_eq!(p.scope, PolicyScope::Global);
        assert!(!pick_policy(vec![]).enabled);
    }

    #[test]
    fn safeguards_reject_ineligible_drafts() {
        let p = policy(1);
        let now = Utc::now();
        assert_eq!(evaluate_eligibility(&draft(), &p, OK, now), Ok(()));

        let mut d = draft();
        d.manual_touch = true;
        assert_eq!(
            evaluate_eligibility(&d, &p, OK, now),
            Err(SkipReason::ManualActionTaken)
        );
        let mut d = draft();
        d.status = status::REJECTED.into();
        assert_eq!(
            evaluate_eligibility(&d, &p, OK, now),
            Err(SkipReason::NotPending)
        );
        let mut d = draft();
        d.confidence = Some(0.5);
        assert_eq!(
            evaluate_eligibility(&d, &p, OK, now),
            Err(SkipReason::LowConfidence)
        );
        let mut d = draft();
        d.missing_fields = vec!["origin".into()];
        assert_eq!(
            evaluate_eligibility(&d, &p, OK, now),
            Err(SkipReason::MissingMandatoryFields)
        );
        let mut d = draft();
        d.duplicate_of_draft_id = Some("d0".into());
        assert_eq!(
            evaluate_eligibility(&d, &p, OK, now),
            Err(SkipReason::Duplicate)
        );
        let mut d = draft();
        d.classification = Some("RATE_NEGOTIATION".into());
        assert_eq!(
            evaluate_eligibility(&d, &p, OK, now),
            Err(SkipReason::IneligibleCategory)
        );
        let mut d = draft();
        d.created_at = now - Duration::minutes(5);
        assert_eq!(
            evaluate_eligibility(&d, &p, OK, now),
            Err(SkipReason::WithinGracePeriod)
        );
        let inactive = MasterDataChecks {
            client_active: false,
            sales_member_valid: true,
        };
        assert_eq!(
            evaluate_eligibility(&draft(), &p, inactive, now),
            Err(SkipReason::ClientInactive)
        );
    }

    #[test]
    fn identifiers_normalise_and_ignore_display_names() {
        assert_eq!(
            normalize_identifier("email", "\"Priya S\" <Priya.S@Acme.COM>").as_deref(),
            Some("priya.s@acme.com")
        );
        assert_eq!(normalize_identifier("email", "not-an-email"), None);
        assert_eq!(
            normalize_identifier("whatsapp", "whatsapp:+91 98400-12345").as_deref(),
            Some("+919840012345")
        );
        assert_eq!(
            normalize_identifier("sms", "0091 98400 12345").as_deref(),
            Some("+919840012345")
        );
        assert_eq!(normalize_identifier("sms", "12345"), None);
    }

    #[test]
    fn missing_fields_never_guessed() {
        let x = ExtractedEnquiry {
            origin: Some("Chennai".into()),
            transport_mode: Some("sea".into()),
            ..Default::default()
        };
        assert_eq!(
            x.missing_mandatory(),
            vec!["destination", "commodity", "cargoQuantity"]
        );
    }

    #[test]
    fn mapping_only_emits_valid_lookup_codes() {
        let codes = LookupCodes {
            service_types: ["sea".to_string()].into(),
            incoterms: ["FOB".to_string()].into(),
            enquiry_sources: ["email".to_string()].into(),
            ..Default::default()
        };
        let x = ExtractedEnquiry {
            transport_mode: Some("Sea".into()),
            incoterms: Some("fob".into()),
            container_type: Some("40 footer".into()),
            origin: Some("Chennai".into()),
            gross_weight_kg: Some(1200.0),
            ..Default::default()
        };
        let b = enquiry_body_from_extracted(&x, "c1", "u1", "email", &codes);
        assert_eq!(b["serviceType"], "sea");
        assert_eq!(b["incoterms"], "FOB");
        assert!(b.get("seaContainerType").is_none());
        assert!(b["enquiryRemarks"]
            .as_str()
            .unwrap()
            .contains("Container: 40 footer"));
        assert_eq!(b["grossWeightKg"], 1200.0);
        assert_eq!(b["clientId"], "c1");
        assert_eq!(b["source"], "email");
    }
}

/// Reader-facing name of a mandatory field code (used in notifications and e-mails).
pub fn field_label(code: &str) -> &str {
    match code {
        "origin" => "origin",
        "destination" => "destination",
        "transportMode" => "transport mode",
        "commodity" => "commodity",
        "cargoQuantity" => "cargo quantity",
        other => other,
    }
}

fn channel_label(channel: &str) -> &str {
    match channel {
        "email" => "e-mail",
        "whatsapp" => "WhatsApp",
        "sms" => "SMS",
        other => other,
    }
}

#[cfg(test)]
mod label_tests {
    #[test]
    fn notification_labels_are_readable() {
        assert_eq!(super::field_label("transportMode"), "transport mode");
        assert_eq!(super::field_label("cargoQuantity"), "cargo quantity");
        assert_eq!(super::channel_label("whatsapp"), "WhatsApp");
    }
}
