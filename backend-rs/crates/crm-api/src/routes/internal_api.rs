//! Internal service API for the lead-ingest microservice (ADR-0003).
//!
//! Not routed by nginx (only `/api/*` is public) and every request must carry an HMAC signature
//! (`lcm_auth::service_auth`, secret `INTERNAL_API_SECRET`). The CRM stays the source of truth:
//! lead-ingest asks it *who* a message belongs to and hands it drafts / follow-ups to record, and
//! the CRM applies its own business rules (`lcm_enquiry::automation`).
#![allow(clippy::result_large_err)]

use crate::state::AppState;
use axum::body::Bytes;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, Method, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::{DateTime, Utc};
use lcm_auth::service_auth::{self, VerifyError};
use lcm_db::begin_tenant_tx;
use lcm_enquiry::automation::{create_draft, normalize_identifier, NewDraft};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/internal/v1/identity/resolve", post(resolve_identity))
        .route("/internal/v1/channels/verify-inbound", post(verify_inbound))
        .route("/internal/v1/enquiry-drafts", post(create_enquiry_draft))
        .route("/internal/v1/enquiry-activities", post(create_activity))
        .route("/internal/v1/enquiries/candidates", get(enquiry_candidates))
        .route("/internal/v1/enquiry-drafts/recent", get(recent_drafts))
}

fn err(status: StatusCode, code: &str) -> Response {
    (status, Json(json!({ "error": code }))).into_response()
}

fn authenticate(
    headers: &HeaderMap,
    method: &Method,
    uri: &Uri,
    body: &[u8],
) -> Result<(), Response> {
    let secret = std::env::var("INTERNAL_API_SECRET").unwrap_or_default();
    let path_and_query = uri
        .path_and_query()
        .map(|p| p.as_str())
        .unwrap_or_else(|| uri.path());
    let res = service_auth::verify(
        &secret,
        headers
            .get(service_auth::TIMESTAMP_HEADER)
            .and_then(|v| v.to_str().ok()),
        headers
            .get(service_auth::SIGNATURE_HEADER)
            .and_then(|v| v.to_str().ok()),
        method.as_str(),
        path_and_query,
        body,
        Utc::now().timestamp(),
    );
    match res {
        Ok(()) => Ok(()),
        Err(VerifyError::NotConfigured) => {
            tracing::error!("INTERNAL_API_SECRET missing or shorter than 32 chars");
            Err(err(
                StatusCode::SERVICE_UNAVAILABLE,
                "internal_api_not_configured",
            ))
        }
        Err(e) => {
            tracing::warn!(error = ?e, path = %uri.path(), "internal API signature rejected");
            Err(err(StatusCode::UNAUTHORIZED, "invalid_signature"))
        }
    }
}

fn parse<T: for<'de> Deserialize<'de>>(body: &[u8]) -> Result<T, Response> {
    serde_json::from_slice(body).map_err(|e| {
        (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "invalid_body", "detail": e.to_string() })),
        )
            .into_response()
    })
}

fn internal(e: impl std::fmt::Display) -> Response {
    tracing::error!(error = %e, "internal API failure");
    err(StatusCode::INTERNAL_SERVER_ERROR, "internal_error")
}

macro_rules! auth {
    ($headers:expr, $method:expr, $uri:expr, $body:expr) => {
        if let Err(r) = authenticate(&$headers, &$method, &$uri, &$body) {
            return r;
        }
    };
}

fn sender_kind(channel: &str) -> &'static str {
    match channel {
        "email" => "email",
        _ => "phone",
    }
}

// ── Identity resolution ──────────────────────────────────────────────────────────────────────────

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ResolveBody {
    channel: String,
    /// Receiving identifier (sales member's inbox / WhatsApp business number / SMS number).
    recipient: String,
    /// Sending identifier (address or number only — display names are never used).
    sender: String,
}

/// Decide whether an inbound message may be processed, and for whom.
/// Decisions: `accept`, `unknown_recipient`, `recipient_not_monitored`, `unknown_sender`,
/// `inactive_client`, `invalid_identifier`.
async fn resolve_identity(
    State(state): State<AppState>,
    method: Method,
    uri: Uri,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    auth!(headers, method, uri, body);
    let b: ResolveBody = match parse(&body) {
        Ok(b) => b,
        Err(r) => return r,
    };
    let channel = b.channel.to_lowercase();
    if !["email", "whatsapp", "sms"].contains(&channel.as_str()) {
        return err(StatusCode::BAD_REQUEST, "unknown_channel");
    }
    let recipient_kind = if channel == "email" {
        "email"
    } else {
        channel.as_str()
    };
    let (Some(recipient), Some(sender)) = (
        normalize_identifier(recipient_kind, &b.recipient),
        normalize_identifier(sender_kind(&channel), &b.sender),
    ) else {
        return Json(json!({ "decision": "invalid_identifier" })).into_response();
    };

    // Receiving channel lookup spans tenants (an identifier is globally unique while active), so
    // it runs on the connection role; everything after is scoped to the owning tenant.
    let ch: Option<(String, String, String, String, bool)> = match sqlx::query_as(
        r#"SELECT sc.id, sc.tenant_id, sc.user_id, sc.verification_status, sc.monitoring_enabled
           FROM sales_channels sc
           WHERE sc.channel = $1 AND sc.identifier = $2 AND sc.active"#,
    )
    .bind(&channel)
    .bind(&recipient)
    .fetch_optional(&state.db)
    .await
    {
        Ok(x) => x,
        Err(e) => return internal(e),
    };
    let Some((channel_id, tenant_id, user_id, vstatus, monitoring)) = ch else {
        return Json(json!({ "decision": "unknown_recipient" })).into_response();
    };
    if vstatus != "verified" || !monitoring {
        return Json(json!({
            "decision": "recipient_not_monitored",
            "tenantId": tenant_id, "salesChannelId": channel_id
        }))
        .into_response();
    }

    let mut tx = match begin_tenant_tx(&state.db, &tenant_id).await {
        Ok(t) => t,
        Err(e) => return internal(e),
    };
    let member: Option<(Option<String>, String)> =
        match sqlx::query_as("SELECT branch_id, role FROM users WHERE id = $1")
            .bind(&user_id)
            .fetch_optional(&mut *tx)
            .await
        {
            Ok(x) => x,
            Err(e) => return internal(e),
        };
    let Some((branch_id, role)) = member.filter(|(_, r)| r != "client_portal") else {
        return Json(json!({ "decision": "recipient_not_monitored", "tenantId": tenant_id }))
            .into_response();
    };
    let _ = role;

    // WhatsApp senders may be registered as a WhatsApp number or a plain phone number.
    let kinds: Vec<&str> = match channel.as_str() {
        "email" => vec!["email"],
        "whatsapp" => vec!["whatsapp", "phone"],
        _ => vec!["phone", "whatsapp"],
    };
    let contact: Option<(String, String, Option<String>, Option<String>, String)> =
        match sqlx::query_as(
            r#"SELECT ci.id, c.id, COALESCE(c.company_name, c.client_name), ci.contact_name,
                  COALESCE(c.status, 'Active')
           FROM client_contact_identifiers ci JOIN clients c ON c.id = ci.client_id
           WHERE ci.identifier = $1 AND ci.kind = ANY($2) AND ci.active
           ORDER BY (COALESCE(c.status, 'Active') ILIKE 'active') DESC, ci.verified DESC
           LIMIT 1"#,
        )
        .bind(&sender)
        .bind(&kinds)
        .fetch_optional(&mut *tx)
        .await
        {
            Ok(x) => x,
            Err(e) => return internal(e),
        };
    let base = json!({
        "tenantId": tenant_id,
        "branchId": branch_id,
        "salesUserId": user_id,
        "salesChannelId": channel_id,
        "recipient": recipient,
        "sender": sender,
    });
    let Some((contact_id, client_id, client_name, contact_name, client_status)) = contact else {
        let mut out = base;
        out["decision"] = json!("unknown_sender");
        return Json(out).into_response();
    };
    let mut out = base;
    out["clientId"] = json!(client_id);
    out["clientName"] = json!(client_name);
    out["contactIdentifierId"] = json!(contact_id);
    out["contactName"] = json!(contact_name);
    out["decision"] = json!(if client_status.eq_ignore_ascii_case("active") {
        "accept"
    } else {
        "inactive_client"
    });
    Json(out).into_response()
}

// ── Channel verification by inbound proof ────────────────────────────────────────────────────────

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VerifyInboundBody {
    channel: String,
    recipient: String,
    text: String,
}

fn extract_codes(text: &str) -> Vec<String> {
    // Matches "LCM-123456" (case-insensitive, optional space/hyphen).
    let upper = text.to_uppercase();
    let mut out = Vec::new();
    let bytes: Vec<char> = upper.chars().collect();
    let mut i = 0;
    while i + 3 <= bytes.len() {
        if bytes[i..i + 3] == ['L', 'C', 'M'] {
            let mut j = i + 3;
            while j < bytes.len() && (bytes[j] == '-' || bytes[j] == ' ') {
                j += 1;
            }
            let digits: String = bytes[j..]
                .iter()
                .take_while(|c| c.is_ascii_digit())
                .collect();
            if digits.len() == 6 {
                out.push(digits);
            }
        }
        i += 1;
    }
    out
}

async fn verify_inbound(
    State(state): State<AppState>,
    method: Method,
    uri: Uri,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    auth!(headers, method, uri, body);
    let b: VerifyInboundBody = match parse(&body) {
        Ok(b) => b,
        Err(r) => return r,
    };
    let channel = b.channel.to_lowercase();
    let kind = if channel == "email" {
        "email"
    } else {
        channel.as_str()
    };
    let Some(recipient) = normalize_identifier(kind, &b.recipient) else {
        return Json(json!({ "verified": false })).into_response();
    };
    let codes = extract_codes(&b.text);
    if codes.is_empty() {
        return Json(json!({ "verified": false })).into_response();
    }
    let pending: Option<(String, String, Option<String>, Option<DateTime<Utc>>)> = match sqlx::query_as(
        r#"SELECT id, tenant_id, verification_code_hash, verification_expires_at FROM sales_channels
           WHERE channel = $1 AND identifier = $2 AND active AND verification_status <> 'verified'"#,
    )
    .bind(&channel)
    .bind(&recipient)
    .fetch_optional(&state.db)
    .await
    {
        Ok(x) => x,
        Err(e) => return internal(e),
    };
    let Some((id, tenant_id, Some(hash), Some(expires))) = pending else {
        return Json(json!({ "verified": false })).into_response();
    };
    if expires < Utc::now() {
        return Json(json!({ "verified": false, "reason": "expired" })).into_response();
    }
    let matched = codes.iter().any(|c| {
        let h = hex::encode(Sha256::digest(format!("{id}:{c}").as_bytes()));
        crate::middleware_layer::constant_time_eq(&h, &hash)
    });
    if !matched {
        return Json(json!({ "verified": false })).into_response();
    }
    let mut tx = match begin_tenant_tx(&state.db, &tenant_id).await {
        Ok(t) => t,
        Err(e) => return internal(e),
    };
    let r = sqlx::query(
        r#"UPDATE sales_channels SET verification_status = 'verified', verified_at = NOW(),
               verification_code_hash = NULL, monitoring_enabled = true, updated_at = NOW()
           WHERE id = $1"#,
    )
    .bind(&id)
    .execute(&mut *tx)
    .await
    .and(
        sqlx::query(
            r#"INSERT INTO sales_channel_events (id, tenant_id, channel_id, action, detail)
               VALUES ($1,$2,$3,'verified',$4)"#,
        )
        .bind(format!("sce_{}", uuid::Uuid::new_v4().simple()))
        .bind(&tenant_id)
        .bind(&id)
        .bind(json!({"method": "inbound_proof"}))
        .execute(&mut *tx)
        .await,
    );
    if let Err(e) = r {
        return internal(e);
    }
    if let Err(e) = tx.commit().await {
        return internal(e);
    }
    Json(json!({ "verified": true, "salesChannelId": id })).into_response()
}

// ── Drafts and follow-ups ────────────────────────────────────────────────────────────────────────

async fn create_enquiry_draft(
    State(state): State<AppState>,
    method: Method,
    uri: Uri,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    auth!(headers, method, uri, body);
    let d: NewDraft = match parse(&body) {
        Ok(b) => b,
        Err(r) => return r,
    };
    let mut tx = match begin_tenant_tx(&state.db, &d.tenant_id).await {
        Ok(t) => t,
        Err(e) => return internal(e),
    };
    let created = match create_draft(&mut tx, &d).await {
        Ok(c) => c,
        Err(e) => {
            tracing::warn!(error = %format!("{e:#}"), "draft rejected");
            return (
                StatusCode::UNPROCESSABLE_ENTITY,
                Json(json!({ "error": "draft_rejected", "detail": e.to_string() })),
            )
                .into_response();
        }
    };
    if let Err(e) = tx.commit().await {
        return internal(e);
    }
    let status = if created.created {
        StatusCode::CREATED
    } else {
        StatusCode::OK
    };
    (status, Json(json!(created))).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ActivityBody {
    tenant_id: String,
    enquiry_id: String,
    kind: String,
    channel: Option<String>,
    source_ref: String,
    summary: Option<String>,
    detail: Option<Value>,
    sales_user_id: Option<String>,
}

/// Attach a follow-up / negotiation / status message to an existing enquiry (no new enquiry).
async fn create_activity(
    State(state): State<AppState>,
    method: Method,
    uri: Uri,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    auth!(headers, method, uri, body);
    let a: ActivityBody = match parse(&body) {
        Ok(b) => b,
        Err(r) => return r,
    };
    if ![
        "inbound_followup",
        "rate_negotiation",
        "status_request",
        "booking_confirmation",
    ]
    .contains(&a.kind.as_str())
    {
        return err(StatusCode::BAD_REQUEST, "unknown_kind");
    }
    let mut tx = match begin_tenant_tx(&state.db, &a.tenant_id).await {
        Ok(t) => t,
        Err(e) => return internal(e),
    };
    let exists: bool =
        match sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM enquiries WHERE id = $1)")
            .bind(&a.enquiry_id)
            .fetch_one(&mut *tx)
            .await
        {
            Ok(x) => x,
            Err(e) => return internal(e),
        };
    if !exists {
        return err(StatusCode::NOT_FOUND, "enquiry_not_found");
    }
    let id = format!("eact_{}", uuid::Uuid::new_v4().simple());
    let inserted = match sqlx::query(
        r#"INSERT INTO enquiry_activities (id, tenant_id, enquiry_id, kind, channel, source_ref, summary, detail)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           ON CONFLICT (tenant_id, source_ref) WHERE source_ref IS NOT NULL DO NOTHING"#,
    )
    .bind(&id)
    .bind(&a.tenant_id)
    .bind(&a.enquiry_id)
    .bind(&a.kind)
    .bind(&a.channel)
    .bind(&a.source_ref)
    .bind(&a.summary)
    .bind(&a.detail)
    .execute(&mut *tx)
    .await
    {
        Ok(r) => r.rows_affected() == 1,
        Err(e) => return internal(e),
    };
    if inserted {
        if let Some(uid) = a.sales_user_id.as_deref() {
            let title = match a.kind.as_str() {
                "rate_negotiation" => "Client replied about rates",
                "status_request" => "Client asked for a shipment update",
                "booking_confirmation" => "Client confirmed a booking",
                _ => "Client follow-up on an enquiry",
            };
            if let Err(e) = lcm_enquiry::automation::notify_user(
                &mut tx,
                &a.tenant_id,
                uid,
                "enquiry_followup",
                title,
                a.summary.as_deref().unwrap_or(""),
                Some(&format!("/enquiries/{}", a.enquiry_id)),
                Some("enquiry"),
                Some(&a.enquiry_id),
            )
            .await
            {
                return internal(e);
            }
        }
    }
    if let Err(e) = tx.commit().await {
        return internal(e);
    }
    Json(json!({ "recorded": inserted, "duplicate": !inserted })).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CandidateQuery {
    tenant_id: String,
    client_id: String,
    limit: Option<i64>,
}

/// Recent open enquiries for a client — lead-ingest uses these to link follow-ups (by reference
/// number in the subject/body, or by route/commodity similarity) instead of creating duplicates.
async fn enquiry_candidates(
    State(state): State<AppState>,
    method: Method,
    uri: Uri,
    headers: HeaderMap,
    Query(q): Query<CandidateQuery>,
) -> Response {
    auth!(headers, method, uri, Bytes::new());
    let mut tx = match begin_tenant_tx(&state.db, &q.tenant_id).await {
        Ok(t) => t,
        Err(e) => return internal(e),
    };
    let rows: Vec<(
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        DateTime<Utc>,
    )> = match sqlx::query_as(
        r#"SELECT id, enquiry_id, status_code, origin_city, dest_city, commodity_description,
                      service_type_code, created_at
               FROM enquiries
               WHERE client_id = $1 AND COALESCE(status_code, 'New') <> 'Closed'
                 AND created_at > NOW() - INTERVAL '120 days'
               ORDER BY created_at DESC LIMIT $2"#,
    )
    .bind(&q.client_id)
    .bind(q.limit.unwrap_or(20).clamp(1, 50))
    .fetch_all(&mut *tx)
    .await
    {
        Ok(r) => r,
        Err(e) => return internal(e),
    };
    Json(json!({ "items": rows.into_iter().map(|r| json!({
        "id": r.0, "reference": r.1, "status": r.2, "origin": r.3, "destination": r.4,
        "commodity": r.5, "transportMode": r.6, "createdAt": r.7
    })).collect::<Vec<_>>() }))
    .into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecentQuery {
    tenant_id: String,
    client_id: String,
    hours: Option<i32>,
}

/// Recent drafts for a client (duplicate detection input).
async fn recent_drafts(
    State(state): State<AppState>,
    method: Method,
    uri: Uri,
    headers: HeaderMap,
    Query(q): Query<RecentQuery>,
) -> Response {
    auth!(headers, method, uri, Bytes::new());
    let mut tx = match begin_tenant_tx(&state.db, &q.tenant_id).await {
        Ok(t) => t,
        Err(e) => return internal(e),
    };
    let rows: Vec<(String, String, Option<Value>, Option<String>, DateTime<Utc>)> =
        match sqlx::query_as(
            r#"SELECT id, status, extracted_json, conversation_key, created_at FROM enquiry_drafts
           WHERE client_id = $1 AND created_at > NOW() - make_interval(hours => $2::int)
           ORDER BY created_at DESC LIMIT 50"#,
        )
        .bind(&q.client_id)
        .bind(q.hours.unwrap_or(72).clamp(1, 720))
        .fetch_all(&mut *tx)
        .await
        {
            Ok(r) => r,
            Err(e) => return internal(e),
        };
    Json(json!({ "items": rows.into_iter().map(|r| json!({
        "id": r.0, "status": r.1, "extracted": r.2, "conversationKey": r.3, "createdAt": r.4
    })).collect::<Vec<_>>() }))
    .into_response()
}

#[cfg(test)]
mod tests {
    use super::extract_codes;

    #[test]
    fn verification_codes_are_found_in_free_text() {
        assert_eq!(extract_codes("hi LCM-123456 thanks"), vec!["123456"]);
        assert_eq!(extract_codes("code: lcm 654321"), vec!["654321"]);
        assert!(extract_codes("LCM-12345").is_empty());
        assert!(extract_codes("nothing here").is_empty());
    }
}
