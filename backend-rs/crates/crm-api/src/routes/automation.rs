//! Enquiry automation — staff-facing API (ADR-0003).
//!
//! * Draft inbox: list by bucket, detail + history, edit, approve, reject, request clarification.
//! * Auto-approval policies (Sales member > Branch > Global) and run history.
//! * Sales members' communication channels: register, verify (inbound proof), (de)activate, history.
//! * Client contact identifiers, branches, in-app notifications.
//!
//! All tenant data access runs in RLS-enforced tenant transactions (`staff::tenant_tx`).

use crate::routes::staff::{require_staff, rls_error, tenant_tx};
use crate::state::AppState;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use chrono::{DateTime, Utc};
use lcm_auth::UserRow;
use lcm_enquiry::automation::{
    self as auto, approve_draft, edit_draft, normalize_identifier, reject_draft,
    request_clarification, ApprovalMode, ApproveOutcome, ExtractedEnquiry, TransitionOutcome,
};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

pub fn router() -> Router<AppState> {
    Router::new()
        // Draft inbox
        .route("/api/automation/summary", get(summary))
        .route("/api/automation/drafts", get(list_drafts))
        .route(
            "/api/automation/drafts/{id}",
            get(get_draft).patch(patch_draft),
        )
        .route("/api/automation/drafts/{id}/approve", post(approve))
        .route("/api/automation/drafts/{id}/reject", post(reject))
        .route(
            "/api/automation/drafts/{id}/request-clarification",
            post(clarify),
        )
        // Policies + runs
        .route(
            "/api/automation/policies",
            get(list_policies).put(upsert_policy),
        )
        .route("/api/automation/policies/{id}", delete(delete_policy))
        .route("/api/automation/runs", get(list_runs))
        // Sales channels
        .route("/api/me/channels", get(my_channels).post(register_channel))
        .route(
            "/api/me/channels/{id}/verification",
            post(restart_verification),
        )
        .route("/api/me/channels/{id}/activate", post(activate_channel))
        .route("/api/me/channels/{id}/deactivate", post(deactivate_channel))
        .route("/api/me/channels/{id}/history", get(channel_history))
        .route("/api/automation/channels", get(team_channels))
        // Client contact identifiers
        .route(
            "/api/clients/{id}/contact-identifiers",
            get(list_client_identifiers).post(add_client_identifier),
        )
        .route(
            "/api/clients/{id}/contact-identifiers/{iid}",
            delete(remove_client_identifier),
        )
        // Branches
        .route("/api/branches", get(list_branches).post(create_branch))
        .route("/api/branches/{id}", put(update_branch))
        .route("/api/users/{id}/branch", put(set_user_branch))
        // Notifications
        .route("/api/notifications", get(list_notifications))
        .route("/api/notifications/{id}/read", post(mark_read))
        .route("/api/notifications/read-all", post(mark_all_read))
}

// ── helpers ──────────────────────────────────────────────────────────────────────────────────────

fn is_manager(u: &UserRow) -> bool {
    u.role == "admin" || u.role == "boss" || u.is_super_user || u.is_platform_admin
}

fn err(status: StatusCode, detail: &str) -> Response {
    (status, Json(json!({ "detail": detail }))).into_response()
}

fn internal(e: &anyhow::Error) -> Response {
    tracing::error!(error = %format!("{e:#}"), "automation request failed");
    err(StatusCode::INTERNAL_SERVER_ERROR, "Request failed")
}

fn bad_request(e: &anyhow::Error) -> Response {
    tracing::warn!(error = %format!("{e:#}"), "automation request rejected");
    // Domain errors are phrased for users (bail! messages in lcm-enquiry); keep the top message only.
    err(StatusCode::UNPROCESSABLE_ENTITY, &e.to_string())
}

macro_rules! staff {
    ($state:expr, $headers:expr, $jar:expr) => {
        match require_staff(&$state, &$headers, &$jar).await {
            Ok(u) => u,
            Err(e) => return e.into_response(),
        }
    };
}

macro_rules! ttx {
    ($state:expr, $tenant:expr) => {
        match tenant_tx(&$state, $tenant).await {
            Ok(t) => t,
            Err(e) => return e.into_response(),
        }
    };
}

macro_rules! commit {
    ($tx:expr) => {
        if let Err(e) = $tx.commit().await {
            return rls_error(&e).into_response();
        }
    };
}

/// Sales members act on their own drafts; managers on any draft in the tenant.
async fn can_act_on_draft(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user: &UserRow,
    id: &str,
) -> Result<bool, sqlx::Error> {
    if is_manager(user) {
        return sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM enquiry_drafts WHERE id = $1)")
            .bind(id)
            .fetch_one(&mut **tx)
            .await;
    }
    sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM enquiry_drafts WHERE id = $1 AND sales_user_id = $2)",
    )
    .bind(id)
    .bind(&user.id)
    .fetch_one(&mut **tx)
    .await
}

// ── Draft inbox ──────────────────────────────────────────────────────────────────────────────────

const BUCKET_SQL: &[(&str, &str)] = &[
    ("pending", "d.status = 'PENDING_REVIEW'"),
    ("needs_clarification", "d.status = 'NEEDS_CLARIFICATION'"),
    ("approved", "d.status = 'APPROVED'"),
    ("auto_approved", "d.status = 'AUTO_APPROVED'"),
    ("rejected", "d.status = 'REJECTED'"),
    ("duplicates", "d.status = 'DUPLICATE'"),
    (
        "incomplete",
        "d.status IN ('PENDING_REVIEW','NEEDS_CLARIFICATION') AND cardinality(d.missing_fields) > 0",
    ),
    (
        "low_confidence",
        "d.status IN ('PENDING_REVIEW','NEEDS_CLARIFICATION') AND COALESCE(d.confidence, 0) < 0.700",
    ),
];

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct InboxQuery {
    bucket: Option<String>,
    sales_user_id: Option<String>,
    q: Option<String>,
    limit: Option<i64>,
    offset: Option<i64>,
}

async fn summary(State(state): State<AppState>, jar: CookieJar, headers: HeaderMap) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    let mut out = serde_json::Map::new();
    for (bucket, cond) in BUCKET_SQL {
        let sql = format!(
            "SELECT COUNT(*)::bigint FROM enquiry_drafts d WHERE {cond} AND ($1 OR d.sales_user_id = $2)"
        );
        let n: i64 = match sqlx::query_scalar(&sql)
            .bind(is_manager(&user))
            .bind(&user.id)
            .fetch_one(&mut *tx)
            .await
        {
            Ok(n) => n,
            Err(e) => return internal(&e.into()),
        };
        out.insert((*bucket).into(), json!(n));
    }
    Json(json!({ "counts": out, "scope": if is_manager(&user) { "team" } else { "mine" } }))
        .into_response()
}

type DraftListRow = (
    String,
    String,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<f64>,
    Vec<String>,
    Option<Value>,
    Option<String>,
    Option<String>,
    i32,
    DateTime<Utc>,
    Option<DateTime<Utc>>,
    Option<String>,
);

fn draft_list_json(r: DraftListRow) -> Value {
    let summary =
        r.9.as_ref()
            .and_then(|x| x.get("summary"))
            .cloned()
            .unwrap_or(Value::Null);
    json!({
        "id": r.0,
        "status": r.1,
        "salesUserId": r.2,
        "salesUserName": r.3,
        "clientId": r.4,
        "clientName": r.5,
        "channel": r.6,
        "confidence": r.7,
        "missingFields": r.8,
        "summary": summary,
        "classification": r.10,
        "enquiryId": r.11,
        "version": r.12,
        "createdAt": r.13,
        "approvedAt": r.14,
        "approvalMode": r.15,
    })
}

async fn list_drafts(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Query(q): Query<InboxQuery>,
) -> Response {
    let user = staff!(state, headers, jar);
    let bucket = q.bucket.unwrap_or_else(|| "pending".into());
    let Some((_, cond)) = BUCKET_SQL.iter().find(|(b, _)| *b == bucket) else {
        return err(StatusCode::BAD_REQUEST, "Unknown bucket");
    };
    let limit = q.limit.unwrap_or(50).clamp(1, 200);
    let offset = q.offset.unwrap_or(0).max(0);
    // Sales members only see their own drafts; managers may filter by member.
    let owner = if is_manager(&user) {
        q.sales_user_id.clone()
    } else {
        Some(user.id.clone())
    };
    let search =
        q.q.as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| format!("%{}%", s.replace('%', "\\%").replace('_', "\\_")));
    let sql = format!(
        r#"SELECT d.id, d.status, d.sales_user_id, u.name, d.client_id,
                  COALESCE(c.company_name, c.client_name), d.channel, d.confidence::float8,
                  d.missing_fields, d.extracted_json, d.classification, d.enquiry_id, d.version,
                  d.created_at, d.approved_at, d.approval_mode
           FROM enquiry_drafts d
           LEFT JOIN users u ON u.id = d.sales_user_id
           LEFT JOIN clients c ON c.id = d.client_id
           WHERE {cond}
             AND ($1::text IS NULL OR d.sales_user_id = $1)
             AND ($2::text IS NULL
                  OR COALESCE(c.company_name, c.client_name, '') ILIKE $2
                  OR COALESCE(d.extracted_json->>'summary', '') ILIKE $2
                  OR COALESCE(d.extracted_json->>'commodity', '') ILIKE $2)
           ORDER BY d.created_at {}
           LIMIT $3 OFFSET $4"#,
        if bucket == "pending" || bucket == "incomplete" {
            "ASC"
        } else {
            "DESC"
        }
    );
    let mut tx = ttx!(state, &user.tenant_id);
    let rows: Vec<DraftListRow> = match sqlx::query_as(&sql)
        .bind(&owner)
        .bind(&search)
        .bind(limit)
        .bind(offset)
        .fetch_all(&mut *tx)
        .await
    {
        Ok(r) => r,
        Err(e) => return internal(&e.into()),
    };
    let items: Vec<Value> = rows.into_iter().map(draft_list_json).collect();
    let has_more = items.len() as i64 == limit;
    Json(json!({ "items": items, "bucket": bucket, "hasMore": has_more, "offset": offset }))
        .into_response()
}

async fn get_draft(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    match can_act_on_draft(&mut tx, &user, &id).await {
        Ok(true) => {}
        Ok(false) => return err(StatusCode::NOT_FOUND, "Draft not found"),
        Err(e) => return internal(&e.into()),
    }
    let row: Option<(
        DraftListRow,
        Option<Value>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<Value>,
        Option<String>,
    )> = match sqlx::query_as::<_, DraftListRow>(
        r#"SELECT d.id, d.status, d.sales_user_id, u.name, d.client_id,
                  COALESCE(c.company_name, c.client_name), d.channel, d.confidence::float8,
                  d.missing_fields, d.extracted_json, d.classification, d.enquiry_id, d.version,
                  d.created_at, d.approved_at, d.approval_mode
           FROM enquiry_drafts d
           LEFT JOIN users u ON u.id = d.sales_user_id
           LEFT JOIN clients c ON c.id = d.client_id
           WHERE d.id = $1"#,
    )
    .bind(&id)
    .fetch_optional(&mut *tx)
    .await
    {
        Ok(Some(base)) => {
            let extra: (
                Option<Value>,
                Option<String>,
                Option<String>,
                Option<String>,
                Option<Value>,
                Option<String>,
            ) = match sqlx::query_as(
                r#"SELECT field_confidence, source_ref, conversation_key, duplicate_of_draft_id,
                          proposed_json, source_message_id
                   FROM enquiry_drafts WHERE id = $1"#,
            )
            .bind(&id)
            .fetch_one(&mut *tx)
            .await
            {
                Ok(x) => x,
                Err(e) => return internal(&e.into()),
            };
            Some((base, extra.0, extra.1, extra.2, extra.3, extra.4, extra.5))
        }
        Ok(None) => None,
        Err(e) => return internal(&e.into()),
    };
    let Some((base, field_conf, source_ref, conv, dup, proposed, legacy_msg)) = row else {
        return err(StatusCode::NOT_FOUND, "Draft not found");
    };
    let extracted = base.9.clone();
    let mut out = draft_list_json(base);
    let events: Vec<(
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        String,
        Option<Value>,
        DateTime<Utc>,
    )> = match sqlx::query_as(
        r#"SELECT e.action, e.from_status, e.to_status, u.name, e.actor_kind, e.detail, e.created_at
               FROM enquiry_draft_events e LEFT JOIN users u ON u.id = e.actor_user_id
               WHERE e.draft_id = $1 ORDER BY e.created_at"#,
    )
    .bind(&id)
    .fetch_all(&mut *tx)
    .await
    {
        Ok(r) => r,
        Err(e) => return internal(&e.into()),
    };
    out["extracted"] = extracted.unwrap_or(json!({}));
    out["fieldConfidence"] = field_conf.unwrap_or(Value::Null);
    out["sourceRef"] = json!(source_ref);
    out["sourceMessageId"] = json!(legacy_msg);
    out["conversationKey"] = json!(conv);
    out["duplicateOfDraftId"] = json!(dup);
    out["proposed"] = proposed.unwrap_or(json!({}));
    out["history"] = json!(events
        .into_iter()
        .map(|(action, from, to, actor, kind, detail, at)| json!({
            "action": action, "fromStatus": from, "toStatus": to, "actorName": actor,
            "actorKind": kind, "detail": detail, "at": at
        }))
        .collect::<Vec<_>>());
    Json(out).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EditBody {
    version: Option<i32>,
    extracted: ExtractedEnquiry,
    client_id: Option<String>,
}

fn transition_response(o: TransitionOutcome) -> Response {
    match o {
        TransitionOutcome::Done { status, version } => {
            Json(json!({ "status": status, "version": version })).into_response()
        }
        TransitionOutcome::Conflict { current_status } => (
            StatusCode::CONFLICT,
            Json(json!({
                "detail": "This draft was changed by someone else. Reload and try again.",
                "currentStatus": current_status
            })),
        )
            .into_response(),
        TransitionOutcome::NotFound => err(StatusCode::NOT_FOUND, "Draft not found"),
    }
}

async fn patch_draft(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<EditBody>,
) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    match can_act_on_draft(&mut tx, &user, &id).await {
        Ok(true) => {}
        Ok(false) => return err(StatusCode::NOT_FOUND, "Draft not found"),
        Err(e) => return internal(&e.into()),
    }
    let out = match edit_draft(
        &mut tx,
        &id,
        &user.id,
        body.version,
        &body.extracted,
        body.client_id.as_deref(),
    )
    .await
    {
        Ok(o) => o,
        Err(e) => return bad_request(&e),
    };
    commit!(tx);
    transition_response(out)
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ApproveBody {
    version: Option<i32>,
    client_id: Option<String>,
    extracted: Option<ExtractedEnquiry>,
}

async fn approve(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    body: Option<Json<ApproveBody>>,
) -> Response {
    let user = staff!(state, headers, jar);
    let body = body.map(|b| b.0).unwrap_or_default();
    let mut tx = ttx!(state, &user.tenant_id);
    match can_act_on_draft(&mut tx, &user, &id).await {
        Ok(true) => {}
        Ok(false) => return err(StatusCode::NOT_FOUND, "Draft not found"),
        Err(e) => return internal(&e.into()),
    }
    let mode = ApprovalMode::Manual {
        user_id: user.id.clone(),
    };
    let out = match approve_draft(
        &mut tx,
        &id,
        &mode,
        body.version,
        body.extracted.as_ref(),
        body.client_id.as_deref(),
        None,
    )
    .await
    {
        Ok(o) => o,
        Err(e) => return bad_request(&e),
    };
    match out {
        ApproveOutcome::Approved { enquiry_id } => {
            commit!(tx);
            Json(json!({ "status": auto::status::APPROVED, "enquiryId": enquiry_id }))
                .into_response()
        }
        ApproveOutcome::Conflict { current_status } => (
            StatusCode::CONFLICT,
            Json(json!({
                "detail": "This draft was changed by someone else. Reload and try again.",
                "currentStatus": current_status
            })),
        )
            .into_response(),
        ApproveOutcome::NotFound => err(StatusCode::NOT_FOUND, "Draft not found"),
        ApproveOutcome::Skipped(_) => err(StatusCode::CONFLICT, "Draft is not eligible"),
    }
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ReasonBody {
    version: Option<i32>,
    reason: Option<String>,
    message: Option<String>,
}

async fn reject(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    body: Option<Json<ReasonBody>>,
) -> Response {
    let user = staff!(state, headers, jar);
    let body = body.map(|b| b.0).unwrap_or_default();
    let mut tx = ttx!(state, &user.tenant_id);
    match can_act_on_draft(&mut tx, &user, &id).await {
        Ok(true) => {}
        Ok(false) => return err(StatusCode::NOT_FOUND, "Draft not found"),
        Err(e) => return internal(&e.into()),
    }
    let out = match reject_draft(&mut tx, &id, &user.id, body.version, body.reason.as_deref()).await
    {
        Ok(o) => o,
        Err(e) => return internal(&e),
    };
    commit!(tx);
    transition_response(out)
}

async fn clarify(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    body: Option<Json<ReasonBody>>,
) -> Response {
    let user = staff!(state, headers, jar);
    let body = body.map(|b| b.0).unwrap_or_default();
    let mut tx = ttx!(state, &user.tenant_id);
    match can_act_on_draft(&mut tx, &user, &id).await {
        Ok(true) => {}
        Ok(false) => return err(StatusCode::NOT_FOUND, "Draft not found"),
        Err(e) => return internal(&e.into()),
    }
    let out = match request_clarification(
        &mut tx,
        &id,
        &user.id,
        body.version,
        body.message.as_deref(),
    )
    .await
    {
        Ok(o) => o,
        Err(e) => return internal(&e),
    };
    commit!(tx);
    transition_response(out)
}

// ── Policies ─────────────────────────────────────────────────────────────────────────────────────

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PolicyBody {
    scope: String,
    branch_id: Option<String>,
    user_id: Option<String>,
    enabled: bool,
    pending_threshold: i32,
    min_confidence: f64,
    #[serde(default = "yes")]
    require_mandatory_fields: bool,
    eligible_categories: Option<Vec<String>>,
    grace_period_minutes: Option<i32>,
    max_batch_size: Option<i32>,
    max_approvals_per_run: Option<i32>,
    max_retries: Option<i32>,
}

fn yes() -> bool {
    true
}

type PolicyListRow = (
    String,
    String,
    Option<String>,
    Option<String>,
    bool,
    i32,
    f64,
    bool,
    Vec<String>,
    i32,
    i32,
    i32,
    i32,
    DateTime<Utc>,
);

async fn list_policies(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> Response {
    let user = staff!(state, headers, jar);
    if !is_manager(&user) {
        return err(StatusCode::FORBIDDEN, "Admin only");
    }
    let mut tx = ttx!(state, &user.tenant_id);
    let rows: Vec<PolicyListRow> = match sqlx::query_as(
        r#"SELECT id, scope, branch_id, user_id, enabled, pending_threshold, min_confidence::float8,
                  require_mandatory_fields, eligible_categories, grace_period_minutes, max_batch_size,
                  max_approvals_per_run, max_retries, updated_at
           FROM auto_approval_policies
           ORDER BY CASE scope WHEN 'global' THEN 0 WHEN 'branch' THEN 1 ELSE 2 END, created_at"#,
    )
    .fetch_all(&mut *tx)
    .await
    {
        Ok(r) => r,
        Err(e) => return internal(&e.into()),
    };
    let items: Vec<Value> = rows
        .into_iter()
        .map(|r| {
            json!({
                "id": r.0, "scope": r.1, "branchId": r.2, "userId": r.3, "enabled": r.4,
                "pendingThreshold": r.5, "minConfidence": r.6, "requireMandatoryFields": r.7,
                "eligibleCategories": r.8, "gracePeriodMinutes": r.9, "maxBatchSize": r.10,
                "maxApprovalsPerRun": r.11, "maxRetries": r.12, "updatedAt": r.13
            })
        })
        .collect();
    Json(json!({
        "items": items,
        "precedence": ["user", "branch", "global"],
        "categories": auto::DRAFT_CREATING,
    }))
    .into_response()
}

async fn upsert_policy(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(b): Json<PolicyBody>,
) -> Response {
    let user = staff!(state, headers, jar);
    if !is_manager(&user) {
        return err(StatusCode::FORBIDDEN, "Admin only");
    }
    let (branch, member) = match b.scope.as_str() {
        "global" => (None, None),
        "branch" if b.branch_id.is_some() => (b.branch_id.clone(), None),
        "user" if b.user_id.is_some() => (None, b.user_id.clone()),
        _ => {
            return err(
                StatusCode::BAD_REQUEST,
                "scope must be global, branch (with branchId) or user (with userId)",
            )
        }
    };
    if b.pending_threshold < 0 || !(0.0..=1.0).contains(&b.min_confidence) {
        return err(StatusCode::BAD_REQUEST, "Invalid threshold or confidence");
    }
    let cats = b
        .eligible_categories
        .clone()
        .unwrap_or_else(|| vec!["NEW_FREIGHT_ENQUIRY".into(), "QUOTATION_REQUEST".into()]);
    if cats
        .iter()
        .any(|c| !auto::DRAFT_CREATING.contains(&c.as_str()))
    {
        return err(StatusCode::BAD_REQUEST, "Unknown eligible category");
    }
    let mut tx = ttx!(state, &user.tenant_id);
    let existing: Option<String> = match sqlx::query_scalar(
        r#"SELECT id FROM auto_approval_policies
           WHERE scope = $1 AND branch_id IS NOT DISTINCT FROM $2 AND user_id IS NOT DISTINCT FROM $3"#,
    )
    .bind(&b.scope)
    .bind(&branch)
    .bind(&member)
    .fetch_optional(&mut *tx)
    .await
    {
        Ok(x) => x,
        Err(e) => return internal(&e.into()),
    };
    let id = existing.unwrap_or_else(|| format!("aap_{}", uuid::Uuid::new_v4().simple()));
    let res = sqlx::query(
        r#"INSERT INTO auto_approval_policies
             (id, tenant_id, scope, branch_id, user_id, enabled, pending_threshold, min_confidence,
              require_mandatory_fields, eligible_categories, grace_period_minutes, max_batch_size,
              max_approvals_per_run, max_retries, updated_by, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NOW())
           ON CONFLICT (id) DO UPDATE SET
             enabled = EXCLUDED.enabled, pending_threshold = EXCLUDED.pending_threshold,
             min_confidence = EXCLUDED.min_confidence,
             require_mandatory_fields = EXCLUDED.require_mandatory_fields,
             eligible_categories = EXCLUDED.eligible_categories,
             grace_period_minutes = EXCLUDED.grace_period_minutes,
             max_batch_size = EXCLUDED.max_batch_size,
             max_approvals_per_run = EXCLUDED.max_approvals_per_run,
             max_retries = EXCLUDED.max_retries, updated_by = EXCLUDED.updated_by, updated_at = NOW()"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&b.scope)
    .bind(&branch)
    .bind(&member)
    .bind(b.enabled)
    .bind(b.pending_threshold)
    .bind(b.min_confidence)
    .bind(b.require_mandatory_fields)
    .bind(&cats)
    .bind(b.grace_period_minutes.unwrap_or(15).max(0))
    .bind(b.max_batch_size.unwrap_or(25).max(1))
    .bind(b.max_approvals_per_run.unwrap_or(50).max(1))
    .bind(b.max_retries.unwrap_or(3).max(0))
    .bind(&user.id)
    .execute(&mut *tx)
    .await;
    if let Err(e) = res {
        return bad_request(&anyhow::anyhow!("Policy could not be saved").context(e));
    }
    commit!(tx);
    Json(json!({ "id": id })).into_response()
}

async fn delete_policy(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    let user = staff!(state, headers, jar);
    if !is_manager(&user) {
        return err(StatusCode::FORBIDDEN, "Admin only");
    }
    let mut tx = ttx!(state, &user.tenant_id);
    let n = match sqlx::query("DELETE FROM auto_approval_policies WHERE id = $1")
        .bind(&id)
        .execute(&mut *tx)
        .await
    {
        Ok(r) => r.rows_affected(),
        Err(e) => return internal(&e.into()),
    };
    commit!(tx);
    if n == 0 {
        return err(StatusCode::NOT_FOUND, "Policy not found");
    }
    StatusCode::NO_CONTENT.into_response()
}

async fn list_runs(State(state): State<AppState>, jar: CookieJar, headers: HeaderMap) -> Response {
    let user = staff!(state, headers, jar);
    if !is_manager(&user) {
        return err(StatusCode::FORBIDDEN, "Admin only");
    }
    let mut tx = ttx!(state, &user.tenant_id);
    let rows: Vec<(
        String,
        String,
        Option<String>,
        Option<String>,
        i32,
        i32,
        i32,
        Option<Value>,
        String,
        Option<String>,
        DateTime<Utc>,
    )> = match sqlx::query_as(
        r#"SELECT r.id, r.sales_user_id, u.name, r.policy_scope, r.pending_eligible, r.threshold,
                      r.approved_count, r.skipped, r.status, r.error, r.started_at
               FROM auto_approval_runs r LEFT JOIN users u ON u.id = r.sales_user_id
               WHERE r.status <> 'not_triggered'
               ORDER BY r.started_at DESC LIMIT 100"#,
    )
    .fetch_all(&mut *tx)
    .await
    {
        Ok(r) => r,
        Err(e) => return internal(&e.into()),
    };
    let items: Vec<Value> = rows
        .into_iter()
        .map(|r| {
            json!({
                "id": r.0, "salesUserId": r.1, "salesUserName": r.2, "policyScope": r.3,
                "pendingEligible": r.4, "threshold": r.5, "approvedCount": r.6, "skipped": r.7,
                "status": r.8, "error": r.9, "startedAt": r.10
            })
        })
        .collect();
    Json(json!({ "items": items })).into_response()
}

// ── Sales channels ───────────────────────────────────────────────────────────────────────────────

const CODE_TTL_MINUTES: i64 = 30;
const MAX_VERIFICATION_STARTS: i32 = 10;

fn hash_code(channel_id: &str, code: &str) -> String {
    hex::encode(Sha256::digest(format!("{channel_id}:{code}").as_bytes()))
}

fn new_code() -> String {
    use rand::Rng;
    format!("{:06}", rand::thread_rng().gen_range(0..1_000_000))
}

fn verification_instructions(channel: &str, identifier: &str, code: &str) -> Value {
    let token = format!("LCM-{code}");
    let how = match channel {
        "email" => {
            format!("Send an e-mail to {identifier} with \"{token}\" in the subject or body.")
        }
        "whatsapp" => format!("Send a WhatsApp message containing \"{token}\" to {identifier}."),
        _ => format!("Send an SMS containing \"{token}\" to {identifier}."),
    };
    json!({
        "code": token,
        "expiresInMinutes": CODE_TTL_MINUTES,
        "instructions": how,
        "why": "Verification proves this identifier is yours and that its messages reach the CRM. Monitoring starts only after verification."
    })
}

type ChannelRow = (
    String,
    String,
    String,
    String,
    bool,
    String,
    Option<String>,
    String,
    String,
    Option<DateTime<Utc>>,
    bool,
    bool,
    DateTime<Utc>,
    Option<String>,
);

const CHANNEL_SELECT: &str = r#"SELECT sc.id, sc.user_id, sc.channel, sc.identifier, sc.is_primary,
       sc.provider, sc.provider_account_ref, sc.auth_status, sc.verification_status, sc.verified_at,
       sc.monitoring_enabled, sc.active, sc.created_at, u.name
FROM sales_channels sc LEFT JOIN users u ON u.id = sc.user_id"#;

fn channel_json(r: ChannelRow) -> Value {
    json!({
        "id": r.0, "userId": r.1, "channel": r.2, "identifier": r.3, "isPrimary": r.4,
        "provider": r.5, "providerAccountRef": r.6, "authStatus": r.7,
        "verificationStatus": r.8, "verifiedAt": r.9, "monitoringEnabled": r.10,
        "active": r.11, "createdAt": r.12, "userName": r.13
    })
}

async fn my_channels(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    let rows: Vec<ChannelRow> = match sqlx::query_as(&format!(
        "{CHANNEL_SELECT} WHERE sc.user_id = $1 ORDER BY sc.active DESC, sc.channel, sc.created_at"
    ))
    .bind(&user.id)
    .fetch_all(&mut *tx)
    .await
    {
        Ok(r) => r,
        Err(e) => return internal(&e.into()),
    };
    Json(json!({ "items": rows.into_iter().map(channel_json).collect::<Vec<_>>() })).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TeamQuery {
    user_id: Option<String>,
}

async fn team_channels(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Query(q): Query<TeamQuery>,
) -> Response {
    let user = staff!(state, headers, jar);
    if !is_manager(&user) {
        return err(StatusCode::FORBIDDEN, "Admin only");
    }
    let mut tx = ttx!(state, &user.tenant_id);
    let rows: Vec<ChannelRow> = match sqlx::query_as(&format!(
        "{CHANNEL_SELECT} WHERE ($1::text IS NULL OR sc.user_id = $1) ORDER BY u.name, sc.channel"
    ))
    .bind(&q.user_id)
    .fetch_all(&mut *tx)
    .await
    {
        Ok(r) => r,
        Err(e) => return internal(&e.into()),
    };
    Json(json!({ "items": rows.into_iter().map(channel_json).collect::<Vec<_>>() })).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RegisterChannel {
    channel: String,
    identifier: String,
    provider: Option<String>,
    provider_account_ref: Option<String>,
    is_primary: Option<bool>,
}

async fn register_channel(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(b): Json<RegisterChannel>,
) -> Response {
    let user = staff!(state, headers, jar);
    let channel = b.channel.trim().to_lowercase();
    let kind = match channel.as_str() {
        "email" => "email",
        "whatsapp" | "sms" => channel.as_str(),
        _ => {
            return err(
                StatusCode::BAD_REQUEST,
                "channel must be email, whatsapp or sms",
            )
        }
    };
    let Some(identifier) = normalize_identifier(kind, &b.identifier) else {
        return err(
            StatusCode::BAD_REQUEST,
            if kind == "email" {
                "Enter a valid e-mail address"
            } else {
                "Enter the number in international format, e.g. +91 98400 12345"
            },
        );
    };
    let provider = b.provider.clone().unwrap_or_else(|| {
        if kind == "email" {
            "brevo".into()
        } else {
            "exotel".into()
        }
    });
    let id = format!("sch_{}", uuid::Uuid::new_v4().simple());
    let code = new_code();
    let mut tx = ttx!(state, &user.tenant_id);
    let res = sqlx::query(
        r#"INSERT INTO sales_channels
             (id, tenant_id, user_id, channel, identifier, is_primary, provider, provider_account_ref,
              verification_status, verification_code_hash, verification_expires_at,
              verification_attempts, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending',$9,NOW() + make_interval(mins => $10::int),1,$3)"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(&channel)
    .bind(&identifier)
    .bind(b.is_primary.unwrap_or(false))
    .bind(&provider)
    .bind(&b.provider_account_ref)
    .bind(hash_code(&id, &code))
    .bind(CODE_TTL_MINUTES as i32)
    .execute(&mut *tx)
    .await;
    if let Err(e) = res {
        let unique = e
            .as_database_error()
            .is_some_and(|d| d.constraint() == Some("uq_sales_channel_identifier_active"));
        if unique {
            // Do not reveal whether another workspace owns it.
            return err(
                StatusCode::CONFLICT,
                "This identifier is already registered. Ask your administrator if you believe it belongs to you.",
            );
        }
        return internal(&e.into());
    }
    if let Err(e) = auto_channel_event(
        &mut tx,
        &user,
        &id,
        "registered",
        json!({"identifier": identifier}),
    )
    .await
    {
        return internal(&e);
    }
    commit!(tx);
    (
        StatusCode::CREATED,
        Json(json!({
            "id": id,
            "channel": channel,
            "identifier": identifier,
            "verificationStatus": "pending",
            "verification": verification_instructions(&channel, &identifier, &code),
        })),
    )
        .into_response()
}

async fn auto_channel_event(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user: &UserRow,
    channel_id: &str,
    action: &str,
    detail: Value,
) -> anyhow::Result<()> {
    sqlx::query(
        r#"INSERT INTO sales_channel_events (id, tenant_id, channel_id, action, actor_user_id, detail)
           VALUES ($1,$2,$3,$4,$5,$6)"#,
    )
    .bind(format!("sce_{}", uuid::Uuid::new_v4().simple()))
    .bind(&user.tenant_id)
    .bind(channel_id)
    .bind(action)
    .bind(&user.id)
    .bind(detail)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

async fn owned_channel(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user: &UserRow,
    id: &str,
) -> Result<Option<(String, String, String, bool)>, sqlx::Error> {
    sqlx::query_as(
        r#"SELECT channel, identifier, verification_status, active FROM sales_channels
           WHERE id = $1 AND (user_id = $2 OR $3)"#,
    )
    .bind(id)
    .bind(&user.id)
    .bind(is_manager(user))
    .fetch_optional(&mut **tx)
    .await
}

async fn restart_verification(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    let Some((channel, identifier, vstatus, active)) =
        (match owned_channel(&mut tx, &user, &id).await {
            Ok(x) => x,
            Err(e) => return internal(&e.into()),
        })
    else {
        return err(StatusCode::NOT_FOUND, "Channel not found");
    };
    if !active {
        return err(StatusCode::CONFLICT, "Reactivate the channel first");
    }
    if vstatus == "verified" {
        return err(StatusCode::CONFLICT, "Channel is already verified");
    }
    let code = new_code();
    let n = match sqlx::query(
        r#"UPDATE sales_channels
           SET verification_code_hash = $2, verification_status = 'pending',
               verification_expires_at = NOW() + make_interval(mins => $3::int),
               verification_attempts = verification_attempts + 1, updated_at = NOW()
           WHERE id = $1 AND verification_attempts < $4"#,
    )
    .bind(&id)
    .bind(hash_code(&id, &code))
    .bind(CODE_TTL_MINUTES as i32)
    .bind(MAX_VERIFICATION_STARTS)
    .execute(&mut *tx)
    .await
    {
        Ok(r) => r.rows_affected(),
        Err(e) => return internal(&e.into()),
    };
    if n == 0 {
        return err(
            StatusCode::TOO_MANY_REQUESTS,
            "Too many verification attempts. Ask your administrator to reset this channel.",
        );
    }
    if let Err(e) = auto_channel_event(&mut tx, &user, &id, "verification_sent", json!({})).await {
        return internal(&e);
    }
    commit!(tx);
    Json(json!({ "verification": verification_instructions(&channel, &identifier, &code) }))
        .into_response()
}

async fn activate_channel(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    set_channel_active(state, jar, headers, id, true).await
}

async fn deactivate_channel(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    set_channel_active(state, jar, headers, id, false).await
}

async fn set_channel_active(
    state: AppState,
    jar: CookieJar,
    headers: HeaderMap,
    id: String,
    active: bool,
) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    let Some((_, _, vstatus, _)) = (match owned_channel(&mut tx, &user, &id).await {
        Ok(x) => x,
        Err(e) => return internal(&e.into()),
    }) else {
        return err(StatusCode::NOT_FOUND, "Channel not found");
    };
    // Monitoring only ever runs on verified channels (DB check constraint enforces it too).
    let res = sqlx::query(
        r#"UPDATE sales_channels
           SET active = $2, monitoring_enabled = ($2 AND verification_status = 'verified'),
               deactivated_at = CASE WHEN $2 THEN NULL ELSE NOW() END, updated_at = NOW()
           WHERE id = $1"#,
    )
    .bind(&id)
    .bind(active)
    .execute(&mut *tx)
    .await;
    if let Err(e) = res {
        let unique = e
            .as_database_error()
            .is_some_and(|d| d.constraint() == Some("uq_sales_channel_identifier_active"));
        if unique {
            return err(
                StatusCode::CONFLICT,
                "This identifier is already registered and active.",
            );
        }
        return internal(&e.into());
    }
    let action = if active { "activated" } else { "deactivated" };
    if let Err(e) = auto_channel_event(&mut tx, &user, &id, action, json!({})).await {
        return internal(&e);
    }
    commit!(tx);
    Json(json!({
        "id": id, "active": active,
        "monitoringEnabled": active && vstatus == "verified",
    }))
    .into_response()
}

async fn channel_history(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    match owned_channel(&mut tx, &user, &id).await {
        Ok(Some(_)) => {}
        Ok(None) => return err(StatusCode::NOT_FOUND, "Channel not found"),
        Err(e) => return internal(&e.into()),
    }
    let rows: Vec<(String, Option<String>, Option<Value>, DateTime<Utc>)> = match sqlx::query_as(
        r#"SELECT e.action, u.name, e.detail, e.created_at FROM sales_channel_events e
           LEFT JOIN users u ON u.id = e.actor_user_id
           WHERE e.channel_id = $1 ORDER BY e.created_at DESC"#,
    )
    .bind(&id)
    .fetch_all(&mut *tx)
    .await
    {
        Ok(r) => r,
        Err(e) => return internal(&e.into()),
    };
    Json(json!({ "items": rows.into_iter().map(|(a, n, d, t)| json!({"action": a, "actorName": n, "detail": d, "at": t})).collect::<Vec<_>>() }))
        .into_response()
}

// ── Client contact identifiers ───────────────────────────────────────────────────────────────────

async fn list_client_identifiers(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(client_id): Path<String>,
) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    let rows: Vec<(String, Option<String>, String, String, bool, bool, String)> =
        match sqlx::query_as(
            r#"SELECT id, contact_name, kind, identifier, verified, active, source
           FROM client_contact_identifiers WHERE client_id = $1 ORDER BY kind, identifier"#,
        )
        .bind(&client_id)
        .fetch_all(&mut *tx)
        .await
        {
            Ok(r) => r,
            Err(e) => return internal(&e.into()),
        };
    Json(json!({ "items": rows.into_iter().map(|r| json!({
        "id": r.0, "contactName": r.1, "kind": r.2, "identifier": r.3,
        "verified": r.4, "active": r.5, "source": r.6
    })).collect::<Vec<_>>() }))
    .into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct IdentifierBody {
    kind: String,
    identifier: String,
    contact_name: Option<String>,
}

async fn add_client_identifier(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(client_id): Path<String>,
    Json(b): Json<IdentifierBody>,
) -> Response {
    let user = staff!(state, headers, jar);
    let kind = b.kind.trim().to_lowercase();
    if !["email", "phone", "whatsapp"].contains(&kind.as_str()) {
        return err(
            StatusCode::BAD_REQUEST,
            "kind must be email, phone or whatsapp",
        );
    }
    let Some(ident) = normalize_identifier(&kind, &b.identifier) else {
        return err(
            StatusCode::BAD_REQUEST,
            "Invalid e-mail address or phone number",
        );
    };
    let mut tx = ttx!(state, &user.tenant_id);
    let owned: bool = match sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM clients WHERE id = $1)")
        .bind(&client_id)
        .fetch_one(&mut *tx)
        .await
    {
        Ok(x) => x,
        Err(e) => return internal(&e.into()),
    };
    if !owned {
        return err(StatusCode::NOT_FOUND, "Client not found");
    }
    let id = format!("cci_{}", uuid::Uuid::new_v4().simple());
    let res = sqlx::query(
        r#"INSERT INTO client_contact_identifiers (id, tenant_id, client_id, contact_name, kind, identifier, source)
           VALUES ($1,$2,$3,$4,$5,$6,'manual')"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&client_id)
    .bind(&b.contact_name)
    .bind(&kind)
    .bind(&ident)
    .execute(&mut *tx)
    .await;
    if let Err(e) = res {
        if e.as_database_error()
            .is_some_and(|d| d.is_unique_violation())
        {
            return err(
                StatusCode::CONFLICT,
                "This identifier is already linked to a client",
            );
        }
        return internal(&e.into());
    }
    commit!(tx);
    (
        StatusCode::CREATED,
        Json(json!({ "id": id, "kind": kind, "identifier": ident })),
    )
        .into_response()
}

async fn remove_client_identifier(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path((client_id, iid)): Path<(String, String)>,
) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    let n = match sqlx::query(
        "UPDATE client_contact_identifiers SET active = false, updated_at = NOW() WHERE id = $1 AND client_id = $2",
    )
    .bind(&iid)
    .bind(&client_id)
    .execute(&mut *tx)
    .await
    {
        Ok(r) => r.rows_affected(),
        Err(e) => return internal(&e.into()),
    };
    commit!(tx);
    if n == 0 {
        return err(StatusCode::NOT_FOUND, "Identifier not found");
    }
    StatusCode::NO_CONTENT.into_response()
}

// ── Branches ─────────────────────────────────────────────────────────────────────────────────────

async fn list_branches(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    let rows: Vec<(String, String, Option<String>, String, bool, i64)> = match sqlx::query_as(
        r#"SELECT b.id, b.name, b.code, b.timezone, b.active,
                  (SELECT COUNT(*) FROM users u WHERE u.branch_id = b.id)
           FROM branches b ORDER BY b.name"#,
    )
    .fetch_all(&mut *tx)
    .await
    {
        Ok(r) => r,
        Err(e) => return internal(&e.into()),
    };
    Json(json!({ "items": rows.into_iter().map(|r| json!({
        "id": r.0, "name": r.1, "code": r.2, "timezone": r.3, "active": r.4, "memberCount": r.5
    })).collect::<Vec<_>>() }))
    .into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BranchBody {
    name: String,
    code: Option<String>,
    timezone: Option<String>,
    active: Option<bool>,
}

async fn create_branch(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(b): Json<BranchBody>,
) -> Response {
    let user = staff!(state, headers, jar);
    if !is_manager(&user) {
        return err(StatusCode::FORBIDDEN, "Admin only");
    }
    if b.name.trim().is_empty() {
        return err(StatusCode::BAD_REQUEST, "Branch name is required");
    }
    let id = format!("br_{}", uuid::Uuid::new_v4().simple());
    let mut tx = ttx!(state, &user.tenant_id);
    let res = sqlx::query(
        "INSERT INTO branches (id, tenant_id, name, code, timezone, active) VALUES ($1,$2,$3,$4,$5,$6)",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(b.name.trim())
    .bind(b.code.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(b.timezone.unwrap_or_else(|| "UTC".into()))
    .bind(b.active.unwrap_or(true))
    .execute(&mut *tx)
    .await;
    if let Err(e) = res {
        if e.as_database_error()
            .is_some_and(|d| d.is_unique_violation())
        {
            return err(
                StatusCode::CONFLICT,
                "A branch with this code already exists",
            );
        }
        return internal(&e.into());
    }
    commit!(tx);
    (StatusCode::CREATED, Json(json!({ "id": id }))).into_response()
}

async fn update_branch(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(b): Json<BranchBody>,
) -> Response {
    let user = staff!(state, headers, jar);
    if !is_manager(&user) {
        return err(StatusCode::FORBIDDEN, "Admin only");
    }
    let mut tx = ttx!(state, &user.tenant_id);
    let n = match sqlx::query(
        r#"UPDATE branches SET name = $2, code = $3, timezone = COALESCE($4, timezone),
               active = COALESCE($5, active), updated_at = NOW() WHERE id = $1"#,
    )
    .bind(&id)
    .bind(b.name.trim())
    .bind(b.code.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(&b.timezone)
    .bind(b.active)
    .execute(&mut *tx)
    .await
    {
        Ok(r) => r.rows_affected(),
        Err(e) => return internal(&e.into()),
    };
    commit!(tx);
    if n == 0 {
        return err(StatusCode::NOT_FOUND, "Branch not found");
    }
    Json(json!({ "id": id })).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UserBranchBody {
    branch_id: Option<String>,
}

async fn set_user_branch(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(b): Json<UserBranchBody>,
) -> Response {
    let user = staff!(state, headers, jar);
    if !is_manager(&user) {
        return err(StatusCode::FORBIDDEN, "Admin only");
    }
    let mut tx = ttx!(state, &user.tenant_id);
    if let Some(bid) = b.branch_id.as_deref() {
        let ok: bool =
            match sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM branches WHERE id = $1)")
                .bind(bid)
                .fetch_one(&mut *tx)
                .await
            {
                Ok(x) => x,
                Err(e) => return internal(&e.into()),
            };
        if !ok {
            return err(StatusCode::NOT_FOUND, "Branch not found");
        }
    }
    let n = match sqlx::query("UPDATE users SET branch_id = $2 WHERE id = $1")
        .bind(&id)
        .bind(&b.branch_id)
        .execute(&mut *tx)
        .await
    {
        Ok(r) => r.rows_affected(),
        Err(e) => return internal(&e.into()),
    };
    commit!(tx);
    if n == 0 {
        return err(StatusCode::NOT_FOUND, "User not found");
    }
    Json(json!({ "id": id, "branchId": b.branch_id })).into_response()
}

// ── Notifications ────────────────────────────────────────────────────────────────────────────────

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NotifQuery {
    unread: Option<bool>,
    limit: Option<i64>,
}

async fn list_notifications(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Query(q): Query<NotifQuery>,
) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    let limit = q.limit.unwrap_or(30).clamp(1, 100);
    let rows: Vec<(
        String,
        String,
        String,
        Option<String>,
        Option<String>,
        Option<DateTime<Utc>>,
        DateTime<Utc>,
    )> = match sqlx::query_as(
        r#"SELECT id, kind, title, body, link, read_at, created_at FROM user_notifications
               WHERE user_id = $1 AND (NOT $2 OR read_at IS NULL)
               ORDER BY created_at DESC LIMIT $3"#,
    )
    .bind(&user.id)
    .bind(q.unread.unwrap_or(false))
    .bind(limit)
    .fetch_all(&mut *tx)
    .await
    {
        Ok(r) => r,
        Err(e) => return internal(&e.into()),
    };
    let unread: i64 = match sqlx::query_scalar(
        "SELECT COUNT(*) FROM user_notifications WHERE user_id = $1 AND read_at IS NULL",
    )
    .bind(&user.id)
    .fetch_one(&mut *tx)
    .await
    {
        Ok(n) => n,
        Err(e) => return internal(&e.into()),
    };
    Json(json!({
        "unread": unread,
        "items": rows.into_iter().map(|r| json!({
            "id": r.0, "kind": r.1, "title": r.2, "body": r.3, "link": r.4, "readAt": r.5, "createdAt": r.6
        })).collect::<Vec<_>>()
    }))
    .into_response()
}

async fn mark_read(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    if let Err(e) = sqlx::query(
        "UPDATE user_notifications SET read_at = COALESCE(read_at, NOW()) WHERE id = $1 AND user_id = $2",
    )
    .bind(&id)
    .bind(&user.id)
    .execute(&mut *tx)
    .await
    {
        return internal(&e.into());
    }
    commit!(tx);
    StatusCode::NO_CONTENT.into_response()
}

async fn mark_all_read(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    if let Err(e) = sqlx::query(
        "UPDATE user_notifications SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL",
    )
    .bind(&user.id)
    .execute(&mut *tx)
    .await
    {
        return internal(&e.into());
    }
    commit!(tx);
    StatusCode::NO_CONTENT.into_response()
}
