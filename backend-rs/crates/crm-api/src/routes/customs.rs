//! Customs partner integration (partner-led ICEGATE / CHA filing — references and handoff, not
//! native filing): customs jobs, partner settings, handoff to the partner, partner status callbacks.

use crate::routes::staff::{require_staff, rls_error, tenant_tx};
use crate::state::AppState;
use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use hmac::{Hmac, Mac};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::Sha256;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/api/integrations/customs/jobs",
            get(list_jobs).post(create_job),
        )
        .route(
            "/api/integrations/customs/jobs/{id}",
            get(get_job).patch(patch_job),
        )
        .route("/api/integrations/customs/jobs/{id}/handoff", post(handoff))
        .route(
            "/api/integrations/customs/settings",
            get(get_settings).put(put_settings),
        )
        .route(
            "/api/integrations/customs/webhooks/{provider}",
            post(partner_webhook),
        )
}

pub const STATUSES: &[&str] = &[
    "draft",
    "handed_off",
    "filed",
    "assessed",
    "held",
    "cleared",
    "cancelled",
];
const PROVIDERS: &[&str] = &["manual", "generic_webhook"];

fn err(status: StatusCode, detail: impl Into<String>) -> Response {
    (status, Json(json!({ "detail": detail.into() }))).into_response()
}

fn internal(context: &str, e: &dyn std::fmt::Display) -> Response {
    tracing::error!(error = %e, context, "customs request failed");
    err(StatusCode::INTERNAL_SERVER_ERROR, "Request failed")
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

fn is_manager(u: &lcm_auth::UserRow) -> bool {
    u.role == "admin" || u.role == "boss" || u.is_super_user || u.is_platform_admin
}

const JOB_SQL: &str = r#"SELECT jsonb_build_object(
    'id', j.id, 'enquiryId', j.enquiry_id, 'shipmentId', j.shipment_id, 'clientId', j.client_id,
    'direction', j.direction, 'status', j.status, 'provider', j.provider,
    'partnerJobId', j.partner_job_id, 'billOfEntryNo', j.bill_of_entry_no,
    'shippingBillNo', j.shipping_bill_no, 'icegateRef', j.icegate_ref, 'chaName', j.cha_name,
    'iecCode', j.iec_code, 'payloadSnapshot', j.payload_snapshot,
    'docChecklist', COALESCE(j.doc_checklist, '[]'::jsonb),
    'statusHistory', COALESCE(j.status_history, '[]'::jsonb), 'notes', j.notes,
    'handedOffAt', j.handed_off_at, 'createdAt', j.created_at, 'updatedAt', j.updated_at,
    'portalTemplate', s.portal_url_template)
  FROM customs_jobs j LEFT JOIN customs_partner_settings s ON s.tenant_id = j.tenant_id
  WHERE j.id = $1"#;

/// `portal_url_template` with `{jobId}` / `{partnerJobId}` filled in; http(s) only.
pub fn portal_url(
    template: Option<&str>,
    job_id: &str,
    partner_job_id: Option<&str>,
) -> Option<String> {
    let t = template?.trim();
    if !(t.starts_with("https://") || t.starts_with("http://")) {
        return None;
    }
    let enc = |s: &str| urlencoding::encode(s).into_owned();
    Some(
        t.replace("{jobId}", &enc(job_id))
            .replace("{partnerJobId}", &enc(partner_job_id.unwrap_or(""))),
    )
}

fn finish_job(mut v: Value) -> Value {
    let tmpl = v
        .get("portalTemplate")
        .and_then(|x| x.as_str())
        .map(str::to_string);
    let id = v
        .get("id")
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();
    let pj = v
        .get("partnerJobId")
        .and_then(|x| x.as_str())
        .map(str::to_string);
    if let Some(o) = v.as_object_mut() {
        o.remove("portalTemplate");
        o.insert(
            "portalUrl".into(),
            json!(portal_url(tmpl.as_deref(), &id, pj.as_deref())),
        );
    }
    v
}

pub async fn load_job(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    id: &str,
) -> Result<Option<Value>, sqlx::Error> {
    let v: Option<Value> = sqlx::query_scalar(JOB_SQL)
        .bind(id)
        .fetch_optional(&mut **tx)
        .await?;
    Ok(v.map(finish_job))
}

fn history_entry(status: &str, note: Option<&str>, by: &str) -> Value {
    json!({"status": status, "at": chrono::Utc::now(), "note": note, "by": by})
}

#[derive(Deserialize)]
struct ListQuery {
    limit: Option<i64>,
    offset: Option<i64>,
    status: Option<String>,
}

async fn list_jobs(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Query(q): Query<ListQuery>,
) -> Response {
    let user = staff!(state, headers, jar);
    let limit = q.limit.unwrap_or(50).clamp(1, 200);
    let offset = q.offset.unwrap_or(0).max(0);
    let mut tx = ttx!(state, &user.tenant_id);
    let status = q.status.filter(|s| STATUSES.contains(&s.as_str()));
    let total: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM customs_jobs WHERE ($1::text IS NULL OR status = $1)",
    )
    .bind(&status)
    .fetch_one(&mut *tx)
    .await
    .unwrap_or(0);
    let ids: Result<Vec<String>, _> = sqlx::query_scalar(
        "SELECT id FROM customs_jobs WHERE ($1::text IS NULL OR status = $1) ORDER BY created_at DESC LIMIT $2 OFFSET $3",
    )
    .bind(&status)
    .bind(limit)
    .bind(offset)
    .fetch_all(&mut *tx)
    .await;
    let ids = match ids {
        Ok(i) => i,
        Err(e) => return internal("list", &e),
    };
    let mut items = Vec::with_capacity(ids.len());
    for id in ids {
        if let Ok(Some(v)) = load_job(&mut tx, &id).await {
            items.push(v);
        }
    }
    Json(json!({"items": items, "total": total, "limit": limit, "offset": offset})).into_response()
}

async fn get_job(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    match load_job(&mut tx, &id).await {
        Ok(Some(v)) => Json(v).into_response(),
        Ok(None) => err(StatusCode::NOT_FOUND, "Customs job not found"),
        Err(e) => internal("get", &e),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateBody {
    direction: Option<String>,
    enquiry_id: Option<String>,
    shipment_id: Option<String>,
    client_id: Option<String>,
    notes: Option<String>,
}

/// Create a job (optionally from an enquiry: client, direction and an IEC snapshot are copied).
#[allow(clippy::result_large_err)] // axum Response as the error is intentional (Clippy 1.100+ also checks async fns)
pub async fn create_job_in_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user_id: &str,
    direction: Option<&str>,
    enquiry_id: Option<&str>,
    shipment_id: Option<&str>,
    client_id: Option<&str>,
    notes: Option<&str>,
    checklist: Option<Value>,
) -> Result<String, Response> {
    let mut direction = direction.unwrap_or("import").to_lowercase();
    let mut client_id = client_id.map(str::to_string);
    let mut snapshot = Value::Null;
    if let Some(eid) = enquiry_id {
        let enq: Option<Value> = sqlx::query_scalar("SELECT data FROM v_enquiries WHERE id = $1")
            .bind(eid)
            .fetch_optional(&mut **tx)
            .await
            .map_err(|e| internal("enquiry", &e))?;
        let Some(enq) = enq else {
            return Err(err(StatusCode::BAD_REQUEST, "Enquiry not found"));
        };
        if let Some(st) = enq.get("shipmentType").and_then(|v| v.as_str()) {
            if st == "import" || st == "export" {
                direction = st.into();
            }
        }
        if client_id.is_none() {
            client_id = enq
                .get("clientId")
                .and_then(|v| v.as_str())
                .map(str::to_string);
        }
        snapshot = json!({"enquiry": {
            "enquiryId": enq.get("enquiryId"), "customer": enq.get("customerCompanyName"),
            "serviceType": enq.get("serviceType"), "hsCode": enq.get("hsCode"),
            "commodity": enq.get("commodityDescription"), "origin": enq.get("originCity"),
            "destination": enq.get("destCity"), "dangerousGoods": enq.get("dangerousGoods"),
        }});
    }
    if direction != "import" && direction != "export" {
        return Err(err(
            StatusCode::BAD_REQUEST,
            "Direction must be import or export",
        ));
    }
    let iec: Option<String> = match &client_id {
        Some(c) => sqlx::query_scalar("SELECT iec_code FROM clients WHERE id = $1")
            .bind(c)
            .fetch_optional(&mut **tx)
            .await
            .ok()
            .flatten()
            .flatten(),
        None => None,
    };
    let provider: String = sqlx::query_scalar("SELECT provider FROM customs_partner_settings")
        .fetch_optional(&mut **tx)
        .await
        .ok()
        .flatten()
        .unwrap_or_else(|| "manual".into());
    let id = format!("cj_{}", uuid::Uuid::new_v4().simple());
    sqlx::query(
        r#"INSERT INTO customs_jobs (id, tenant_id, enquiry_id, shipment_id, client_id, direction, status,
               provider, iec_code, payload_snapshot, doc_checklist, status_history, notes, created_by)
           VALUES ($1, current_setting('app.tenant_id', true), $2,$3,$4,$5,'draft',$6,$7,$8,$9,$10,$11,$12)"#,
    )
    .bind(&id)
    .bind(enquiry_id)
    .bind(shipment_id)
    .bind(&client_id)
    .bind(&direction)
    .bind(&provider)
    .bind(iec)
    .bind((!snapshot.is_null()).then_some(snapshot))
    .bind(checklist.unwrap_or_else(|| json!([])))
    .bind(json!([history_entry("draft", Some("created"), user_id)]))
    .bind(notes)
    .bind(user_id)
    .execute(&mut **tx)
    .await
    .map_err(|e| internal("create", &e))?;
    Ok(id)
}

async fn create_job(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(b): Json<CreateBody>,
) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    let id = match create_job_in_tx(
        &mut tx,
        &user.id,
        b.direction.as_deref(),
        b.enquiry_id.as_deref(),
        b.shipment_id.as_deref(),
        b.client_id.as_deref(),
        b.notes.as_deref(),
        None,
    )
    .await
    {
        Ok(i) => i,
        Err(r) => return r,
    };
    let out = load_job(&mut tx, &id).await;
    commit!(tx);
    match out {
        Ok(Some(v)) => (StatusCode::CREATED, Json(v)).into_response(),
        _ => err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Created but could not be read back",
        ),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PatchBody {
    status: Option<String>,
    status_note: Option<String>,
    partner_job_id: Option<String>,
    bill_of_entry_no: Option<String>,
    shipping_bill_no: Option<String>,
    icegate_ref: Option<String>,
    cha_name: Option<String>,
    iec_code: Option<String>,
    notes: Option<String>,
    doc_checklist: Option<Vec<Value>>,
}

fn clean(s: Option<String>, max: usize) -> Option<String> {
    s.map(|v| v.trim().chars().take(max).collect())
}

/// Checklist rows are kept to known keys (code, label, level, attached) so the stored JSON stays small.
fn sanitize_checklist(rows: Vec<Value>) -> Result<Value, String> {
    if rows.len() > 50 {
        return Err("Too many checklist items".into());
    }
    let mut out = Vec::new();
    for r in rows {
        let code = r.get("code").and_then(|v| v.as_str()).unwrap_or("").trim();
        if code.is_empty() || code.len() > 64 {
            return Err("Each checklist item needs a code".into());
        }
        out.push(json!({
            "code": code,
            "label": r.get("label").and_then(|v| v.as_str()).map(|s| s.chars().take(200).collect::<String>()),
            "level": r.get("level").and_then(|v| v.as_str()).filter(|l| ["required", "recommended", "optional"].contains(l)),
            "attached": r.get("attached").and_then(|v| v.as_bool()).unwrap_or(false),
        }));
    }
    Ok(Value::Array(out))
}

#[allow(clippy::result_large_err)] // axum Response as the error is intentional (Clippy 1.100+ also checks async fns)
pub async fn apply_patch(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    id: &str,
    actor: &str,
    status: Option<&str>,
    note: Option<&str>,
    fields: [Option<String>; 7],
    checklist: Option<Value>,
) -> Result<bool, Response> {
    if let Some(s) = status {
        if !STATUSES.contains(&s) {
            return Err(err(StatusCode::BAD_REQUEST, format!("Unknown status: {s}")));
        }
    }
    let [partner, boe, sb, icegate, cha, iec, notes] = fields;
    let entry = status.map(|s| json!([history_entry(s, note, actor)]));
    let n = sqlx::query(
        r#"UPDATE customs_jobs SET
             status = COALESCE($2, status),
             status_history = CASE WHEN $2 IS NOT NULL AND $2 <> status
                                   THEN COALESCE(status_history, '[]'::jsonb) || $3 ELSE status_history END,
             partner_job_id = COALESCE($4, partner_job_id),
             bill_of_entry_no = COALESCE($5, bill_of_entry_no),
             shipping_bill_no = COALESCE($6, shipping_bill_no),
             icegate_ref = COALESCE($7, icegate_ref),
             cha_name = COALESCE($8, cha_name),
             iec_code = COALESCE($9, iec_code),
             notes = COALESCE($10, notes),
             doc_checklist = COALESCE($11, doc_checklist),
             updated_at = NOW()
           WHERE id = $1"#,
    )
    .bind(id)
    .bind(status)
    .bind(entry)
    .bind(partner)
    .bind(boe)
    .bind(sb)
    .bind(icegate)
    .bind(cha)
    .bind(iec)
    .bind(notes)
    .bind(checklist)
    .execute(&mut **tx)
    .await
    .map_err(|e| internal("patch", &e))?
    .rows_affected();
    Ok(n > 0)
}

async fn patch_job(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(b): Json<PatchBody>,
) -> Response {
    let user = staff!(state, headers, jar);
    let checklist = match b.doc_checklist.map(sanitize_checklist).transpose() {
        Ok(c) => c,
        Err(m) => return err(StatusCode::BAD_REQUEST, m),
    };
    let mut tx = ttx!(state, &user.tenant_id);
    let fields = [
        clean(b.partner_job_id, 128),
        clean(b.bill_of_entry_no, 64),
        clean(b.shipping_bill_no, 64),
        clean(b.icegate_ref, 128),
        clean(b.cha_name, 200),
        clean(b.iec_code, 32),
        clean(b.notes, 4000),
    ];
    match apply_patch(
        &mut tx,
        &id,
        &user.id,
        b.status.as_deref(),
        b.status_note.as_deref(),
        fields,
        checklist,
    )
    .await
    {
        Ok(true) => {}
        Ok(false) => return err(StatusCode::NOT_FOUND, "Customs job not found"),
        Err(r) => return r,
    }
    let out = load_job(&mut tx, &id).await;
    commit!(tx);
    match out {
        Ok(Some(v)) => Json(v).into_response(),
        _ => err(StatusCode::NOT_FOUND, "Customs job not found"),
    }
}

fn sign(secret: &str, ts: i64, body: &[u8]) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).expect("hmac key");
    mac.update(ts.to_string().as_bytes());
    mac.update(b".");
    mac.update(body);
    format!("v1={}", hex::encode(mac.finalize().into_bytes()))
}

async fn handoff(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    let job = match load_job(&mut tx, &id).await {
        Ok(Some(v)) => v,
        Ok(None) => return err(StatusCode::NOT_FOUND, "Customs job not found"),
        Err(e) => return internal("load", &e),
    };
    if job["status"] != "draft" {
        return err(StatusCode::CONFLICT, "Only draft jobs can be handed off");
    }
    let settings: Option<(String, bool, Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT provider, enabled, handoff_url, webhook_secret_encrypted FROM customs_partner_settings",
    )
    .fetch_optional(&mut *tx)
    .await
    .ok()
    .flatten();
    let (provider, enabled, url, secret) = settings.unwrap_or(("manual".into(), true, None, None));
    if !enabled {
        return err(
            StatusCode::CONFLICT,
            "Customs partner integration is disabled in settings",
        );
    }
    let mut delivered = false;
    let mut detail: Option<String> = None;
    if provider == "generic_webhook" {
        let Some(url) = url.filter(|u| !u.trim().is_empty()) else {
            return err(
                StatusCode::FAILED_DEPENDENCY,
                "Set the partner handoff URL in Customs settings first",
            );
        };
        let secret = match secret.as_deref().map(lcm_auth::decrypt_secret).transpose() {
            Ok(s) => s,
            Err(_) => {
                return err(
                    StatusCode::FAILED_DEPENDENCY,
                    "The stored webhook secret cannot be read; re-enter it",
                )
            }
        };
        let (client, parsed) = match crate::outbound::checked_client(&url).await {
            Ok(c) => c,
            Err(m) => {
                return err(
                    StatusCode::BAD_REQUEST,
                    format!("Handoff URL rejected: {m}"),
                )
            }
        };
        let body = serde_json::to_vec(&json!({"event": "customs.job.handoff", "job": job}))
            .unwrap_or_default();
        let ts = chrono::Utc::now().timestamp();
        let mut req = client
            .post(parsed)
            .header("content-type", "application/json")
            .header("x-lcm-timestamp", ts.to_string());
        if let Some(s) = secret.as_deref().filter(|s| !s.is_empty()) {
            req = req.header("x-lcm-signature", sign(s, ts, &body));
        }
        match req.body(body).send().await {
            Ok(r) if r.status().is_success() => delivered = true,
            Ok(r) => {
                return err(
                    StatusCode::BAD_GATEWAY,
                    format!(
                        "Partner answered {}. The job was not handed off.",
                        r.status()
                    ),
                );
            }
            Err(e) => {
                return err(
                    StatusCode::BAD_GATEWAY,
                    format!("Could not reach the partner: {}", e.without_url()),
                );
            }
        }
    } else {
        detail = Some("Manual partner: send the job details to your CHA yourself".into());
    }
    if let Err(r) = apply_patch(
        &mut tx,
        &id,
        &user.id,
        Some("handed_off"),
        Some(if delivered {
            "sent to partner"
        } else {
            "manual handoff"
        }),
        Default::default(),
        None,
    )
    .await
    {
        return r;
    }
    let _ = sqlx::query("UPDATE customs_jobs SET handed_off_at = NOW() WHERE id = $1")
        .bind(&id)
        .execute(&mut *tx)
        .await;
    let out = load_job(&mut tx, &id).await;
    commit!(tx);
    match out {
        Ok(Some(v)) => Json(json!({"job": v, "handoff": {"delivered": delivered, "provider": provider, "detail": detail}})).into_response(),
        _ => err(StatusCode::NOT_FOUND, "Customs job not found"),
    }
}

async fn get_settings(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    let row: Option<(String, bool, Option<String>, Option<String>, bool)> = sqlx::query_as(
        r#"SELECT provider, enabled, handoff_url, portal_url_template,
                  COALESCE(length(webhook_secret_encrypted), 0) > 0 FROM customs_partner_settings"#,
    )
    .fetch_optional(&mut *tx)
    .await
    .ok()
    .flatten();
    let (provider, enabled, handoff, portal, secret) =
        row.unwrap_or(("manual".into(), true, None, None, false));
    Json(json!({
        "provider": provider, "enabled": enabled, "handoffUrl": handoff, "portalUrlTemplate": portal,
        "webhookSecretConfigured": secret, "providers": PROVIDERS,
    }))
    .into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SettingsBody {
    provider: Option<String>,
    enabled: Option<bool>,
    handoff_url: Option<String>,
    portal_url_template: Option<String>,
    webhook_secret: Option<String>,
}

async fn put_settings(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(b): Json<SettingsBody>,
) -> Response {
    let user = staff!(state, headers, jar);
    if !is_manager(&user) {
        return err(StatusCode::FORBIDDEN, "Admin only");
    }
    let provider = b.provider.unwrap_or_else(|| "manual".into());
    if !PROVIDERS.contains(&provider.as_str()) {
        return err(
            StatusCode::BAD_REQUEST,
            "Provider must be manual or generic_webhook",
        );
    }
    let handoff = b
        .handoff_url
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if let Some(u) = &handoff {
        if let Err(m) = crate::outbound::checked_client(u).await {
            return err(StatusCode::BAD_REQUEST, format!("Handoff URL: {m}"));
        }
    }
    let portal = b
        .portal_url_template
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if let Some(p) = &portal {
        if !(p.starts_with("https://") || p.starts_with("http://")) {
            return err(
                StatusCode::BAD_REQUEST,
                "Portal URL template must start with https://",
            );
        }
    }
    if provider == "generic_webhook" && handoff.is_none() {
        return err(
            StatusCode::BAD_REQUEST,
            "A handoff URL is required for the webhook provider",
        );
    }
    let secret = b
        .webhook_secret
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(|s| lcm_auth::encrypt_secret(&s));
    let mut tx = ttx!(state, &user.tenant_id);
    let res = sqlx::query(
        r#"INSERT INTO customs_partner_settings (tenant_id, provider, enabled, handoff_url, portal_url_template, webhook_secret_encrypted)
           VALUES (current_setting('app.tenant_id', true), $1, $2, $3, $4, $5)
           ON CONFLICT (tenant_id) DO UPDATE SET provider = EXCLUDED.provider, enabled = EXCLUDED.enabled,
             handoff_url = EXCLUDED.handoff_url, portal_url_template = EXCLUDED.portal_url_template,
             webhook_secret_encrypted = COALESCE(EXCLUDED.webhook_secret_encrypted, customs_partner_settings.webhook_secret_encrypted),
             updated_at = NOW()"#,
    )
    .bind(&provider)
    .bind(b.enabled.unwrap_or(true))
    .bind(&handoff)
    .bind(&portal)
    .bind(secret)
    .execute(&mut *tx)
    .await;
    if let Err(e) = res {
        return internal("settings", &e);
    }
    commit!(tx);
    get_settings(State(state), jar, headers).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WebhookBody {
    tenant_id: String,
    job_id: Option<String>,
    partner_job_id: Option<String>,
    status: Option<String>,
    note: Option<String>,
    bill_of_entry_no: Option<String>,
    shipping_bill_no: Option<String>,
    icegate_ref: Option<String>,
}

/// Partner status callback. Signed with the workspace's webhook secret:
/// `x-lcm-signature: v1=hex(hmac_sha256(secret, "{x-lcm-timestamp}." + body))`, ±5 minutes.
async fn partner_webhook(
    State(state): State<AppState>,
    Path(provider): Path<String>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let Ok(b) = serde_json::from_slice::<WebhookBody>(&body) else {
        return err(StatusCode::BAD_REQUEST, "Invalid payload");
    };
    let ts: i64 = headers
        .get("x-lcm-timestamp")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    if (chrono::Utc::now().timestamp() - ts).abs() > 300 {
        return err(StatusCode::UNAUTHORIZED, "Stale or missing timestamp");
    }
    let presented = headers
        .get("x-lcm-signature")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let mut tx = ttx!(state, &b.tenant_id);
    let secret: Option<Option<String>> = sqlx::query_scalar(
        "SELECT webhook_secret_encrypted FROM customs_partner_settings WHERE provider = $1 AND enabled",
    )
    .bind(&provider)
    .fetch_optional(&mut *tx)
    .await
    .ok()
    .flatten();
    let Some(Some(enc)) = secret else {
        return err(
            StatusCode::UNAUTHORIZED,
            "Webhook not configured for this workspace",
        );
    };
    let Ok(secret) = lcm_auth::decrypt_secret(&enc) else {
        return err(StatusCode::UNAUTHORIZED, "Webhook secret unreadable");
    };
    let expected = sign(&secret, ts, &body);
    let ok = expected.len() == presented.len()
        && expected
            .bytes()
            .zip(presented.bytes())
            .fold(0u8, |d, (x, y)| d | (x ^ y))
            == 0;
    if !ok {
        return err(StatusCode::UNAUTHORIZED, "Bad signature");
    }
    let job_id: Option<String> = match (&b.job_id, &b.partner_job_id) {
        (Some(j), _) => Some(j.clone()),
        (None, Some(p)) => {
            sqlx::query_scalar("SELECT id FROM customs_jobs WHERE partner_job_id = $1")
                .bind(p)
                .fetch_optional(&mut *tx)
                .await
                .ok()
                .flatten()
        }
        _ => None,
    };
    let Some(job_id) = job_id else {
        return err(StatusCode::NOT_FOUND, "Job not found");
    };
    let fields = [
        clean(b.partner_job_id, 128),
        clean(b.bill_of_entry_no, 64),
        clean(b.shipping_bill_no, 64),
        clean(b.icegate_ref, 128),
        None,
        None,
        None,
    ];
    let actor = format!("partner:{provider}");
    match apply_patch(
        &mut tx,
        &job_id,
        &actor,
        b.status.as_deref(),
        b.note.as_deref(),
        fields,
        None,
    )
    .await
    {
        Ok(true) => {}
        Ok(false) => return err(StatusCode::NOT_FOUND, "Job not found"),
        Err(r) => return r,
    }
    commit!(tx);
    Json(json!({"ok": true, "jobId": job_id})).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn portal_urls() {
        assert_eq!(
            portal_url(
                Some("https://cha.example/jobs/{jobId}?ref={partnerJobId}"),
                "cj_1",
                Some("P 9")
            )
            .unwrap(),
            "https://cha.example/jobs/cj_1?ref=P%209"
        );
        assert!(portal_url(Some("javascript:alert(1)"), "x", None).is_none());
        assert!(portal_url(None, "x", None).is_none());
    }

    #[test]
    fn checklist_is_sanitized() {
        let v = sanitize_checklist(vec![
            json!({"code": "bl", "label": "BL", "attached": true, "evil": "x", "level": "bogus"}),
        ])
        .unwrap();
        assert_eq!(
            v,
            json!([{"code": "bl", "label": "BL", "level": null, "attached": true}])
        );
        assert!(sanitize_checklist(vec![json!({"label": "no code"})]).is_err());
    }

    #[test]
    fn signatures_are_stable() {
        assert_eq!(sign("s", 1, b"{}"), sign("s", 1, b"{}"));
        assert_ne!(sign("s", 1, b"{}"), sign("s", 2, b"{}"));
    }
}
