//! HTTP surface: provider webhooks, health/readiness/metrics, and a small admin API for the
//! dead-letter queue. Webhooks only authenticate, normalise and store (one transaction with the
//! job) and return 200 quickly; all slow work happens in the worker.

#![allow(clippy::result_large_err)] // handlers return early with ready-made responses

use crate::adapters::{
    parse_brevo_inbound, parse_exotel_sms, parse_exotel_whatsapp, NormalizedMessage,
};
use crate::config::Config;
use crate::db;
use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::PgPool;
use std::sync::Arc;

#[derive(Clone)]
pub struct HttpState {
    pub db: PgPool,
    pub cfg: Arc<Config>,
    pub metrics: Option<metrics_exporter_prometheus::PrometheusHandle>,
}

pub fn router(state: HttpState) -> Router {
    Router::new()
        .route("/v1/webhooks/email", post(email))
        .route("/v1/webhooks/whatsapp", post(whatsapp))
        .route("/v1/webhooks/sms", post(sms))
        .route(
            "/health",
            get(|| async { Json(json!({"status": "ok", "service": "lead-ingest"})) }),
        )
        .route("/ready", get(ready))
        .route("/metrics", get(metrics_text))
        .route("/admin/failed", get(list_failed))
        .route("/admin/failed/{id}/requeue", post(requeue))
        .route("/admin/messages/{id}", get(message_detail))
        .layer(tower_http::limit::RequestBodyLimitLayer::new(
            10 * 1024 * 1024,
        ))
        .with_state(state)
}

fn ct_eq(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0
}

#[derive(Deserialize)]
struct TokenQuery {
    token: Option<String>,
}

fn client_ip(headers: &HeaderMap, hops: usize) -> String {
    headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .map(|x| {
            x.split(',')
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
        })
        .filter(|p| !p.is_empty())
        .map(|p| p[p.len().saturating_sub(hops.max(1))].to_string())
        .or_else(|| {
            headers
                .get("x-real-ip")
                .and_then(|v| v.to_str().ok())
                .map(str::to_string)
        })
        .unwrap_or_default()
}

fn authorize(cfg: &Config, headers: &HeaderMap, q: &TokenQuery) -> Result<(), Response> {
    if !cfg.webhook_ip_allowlist.is_empty() {
        let ip = client_ip(headers, cfg.trusted_proxy_hops);
        let ok = cfg
            .webhook_ip_allowlist
            .iter()
            .any(|e| ip == *e || (e.ends_with('*') && ip.starts_with(e.trim_end_matches('*'))));
        if !ok {
            return Err((
                StatusCode::FORBIDDEN,
                Json(json!({"error": "ip_not_allowed"})),
            )
                .into_response());
        }
    }
    if cfg.webhook_token.is_empty() {
        return if cfg.is_production() {
            Err((
                StatusCode::SERVICE_UNAVAILABLE,
                Json(json!({"error": "webhook_token_not_configured"})),
            )
                .into_response())
        } else {
            Ok(())
        };
    }
    let presented = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| {
            v.strip_prefix("Bearer ")
                .or_else(|| v.strip_prefix("bearer "))
        })
        .or_else(|| headers.get("x-webhook-token").and_then(|v| v.to_str().ok()))
        .map(str::to_string)
        .or_else(|| q.token.clone());
    match presented {
        Some(t) if ct_eq(t.trim(), &cfg.webhook_token) => Ok(()),
        _ => Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({"error": "invalid_webhook_token"})),
        )
            .into_response()),
    }
}

fn parse_payload(headers: &HeaderMap, body: &[u8]) -> Result<Value, Response> {
    let ct = headers
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_lowercase();
    if ct.contains("application/x-www-form-urlencoded") {
        let s = String::from_utf8_lossy(body);
        let mut map = serde_json::Map::new();
        for pair in s.split('&').filter(|p| !p.is_empty()) {
            let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
            let dec = |x: &str| {
                urlencoding::decode(&x.replace('+', " "))
                    .map(|c| c.into_owned())
                    .unwrap_or_default()
            };
            let (k, v) = (dec(k), dec(v));
            match map.get_mut(&k) {
                Some(Value::String(e)) => e.push_str(&v), // multi-part SMS bodies
                _ => {
                    map.insert(k, Value::String(v));
                }
            }
        }
        return Ok(Value::Object(map));
    }
    serde_json::from_slice(body).map_err(|e| {
        (
            StatusCode::BAD_REQUEST,
            Json(json!({"error": "invalid_payload", "detail": e.to_string()})),
        )
            .into_response()
    })
}

async fn ingest(
    state: &HttpState,
    headers: &HeaderMap,
    q: &TokenQuery,
    body: &[u8],
    parse: fn(&Value) -> Vec<NormalizedMessage>,
    channel: &str,
) -> Response {
    if let Err(r) = authorize(&state.cfg, headers, q) {
        metrics::counter!("lead_ingest_webhook_rejected_total", "channel" => channel.to_string())
            .increment(1);
        return r;
    }
    let payload = match parse_payload(headers, body) {
        Ok(v) => v,
        Err(r) => return r,
    };
    let messages = parse(&payload);
    let (mut accepted, mut duplicates, mut ids) = (0, 0, Vec::new());
    for mut m in messages {
        m.body_text = m.body_text.chars().take(state.cfg.max_body_chars).collect();
        match db::store_message(
            &state.db,
            &m,
            state.cfg.max_attempts,
            state.cfg.clamav_addr.is_some(),
        )
        .await
        {
            Ok(o) if o.duplicate => {
                duplicates += 1;
                ids.push(o.message_id);
            }
            Ok(o) => {
                accepted += 1;
                ids.push(o.message_id);
            }
            Err(e) => {
                // Let the provider retry: nothing partial was committed (single transaction).
                tracing::error!(error = %format!("{e:#}"), channel, "failed to store inbound message");
                return (
                    StatusCode::SERVICE_UNAVAILABLE,
                    Json(json!({"error": "store_failed"})),
                )
                    .into_response();
            }
        }
    }
    metrics::counter!("lead_ingest_messages_received_total", "channel" => channel.to_string())
        .increment(accepted as u64);
    Json(json!({"accepted": accepted, "duplicates": duplicates, "messageIds": ids})).into_response()
}

async fn email(
    State(s): State<HttpState>,
    headers: HeaderMap,
    Query(q): Query<TokenQuery>,
    body: Bytes,
) -> Response {
    ingest(&s, &headers, &q, &body, parse_brevo_inbound, "email").await
}

async fn whatsapp(
    State(s): State<HttpState>,
    headers: HeaderMap,
    Query(q): Query<TokenQuery>,
    body: Bytes,
) -> Response {
    ingest(&s, &headers, &q, &body, parse_exotel_whatsapp, "whatsapp").await
}

async fn sms(
    State(s): State<HttpState>,
    headers: HeaderMap,
    Query(q): Query<TokenQuery>,
    body: Bytes,
) -> Response {
    ingest(&s, &headers, &q, &body, parse_exotel_sms, "sms").await
}

async fn ready(State(s): State<HttpState>) -> Response {
    match sqlx::query("SELECT 1 FROM lead_ingest.message_processing_jobs LIMIT 1")
        .execute(&s.db)
        .await
    {
        Ok(_) => Json(json!({"status": "ready"})).into_response(),
        Err(e) => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({"status": "not_ready", "detail": e.to_string()})),
        )
            .into_response(),
    }
}

async fn metrics_text(State(s): State<HttpState>) -> Response {
    match &s.metrics {
        Some(h) => h.render().into_response(),
        None => "lead_ingest_up 1\n".into_response(),
    }
}

fn admin(cfg: &Config, headers: &HeaderMap) -> Result<(), Response> {
    let tok = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .unwrap_or("");
    if cfg.admin_token.len() >= 24 && ct_eq(tok, &cfg.admin_token) {
        Ok(())
    } else {
        Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({"error": "unauthorized"})),
        )
            .into_response())
    }
}

async fn list_failed(State(s): State<HttpState>, headers: HeaderMap) -> Response {
    if let Err(r) = admin(&s.cfg, &headers) {
        return r;
    }
    let rows: Result<Vec<(String, String, i32, String, chrono::DateTime<chrono::Utc>)>, _> = sqlx::query_as(
        r#"SELECT id, message_id, attempts, error, failed_at FROM lead_ingest.failed_processing_jobs
           WHERE requeued_at IS NULL ORDER BY failed_at DESC LIMIT 200"#,
    )
    .fetch_all(&s.db)
    .await;
    match rows {
        Ok(r) => Json(json!({"items": r.into_iter().map(|x| json!({"id": x.0, "messageId": x.1, "attempts": x.2, "error": x.3, "failedAt": x.4})).collect::<Vec<_>>()})).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({"error": e.to_string()}))).into_response(),
    }
}

async fn requeue(
    State(s): State<HttpState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    if let Err(r) = admin(&s.cfg, &headers) {
        return r;
    }
    match db::requeue_failed(&s.db, &id, "admin").await {
        Ok(true) => Json(json!({"requeued": true})).into_response(),
        Ok(false) => (StatusCode::NOT_FOUND, Json(json!({"error": "not_found"}))).into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"error": e.to_string()})),
        )
            .into_response(),
    }
}

async fn message_detail(
    State(s): State<HttpState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    if let Err(r) = admin(&s.cfg, &headers) {
        return r;
    }
    let msg: Option<Value> = sqlx::query_scalar(
        r#"SELECT jsonb_build_object(
             'id', m.id, 'status', m.status, 'reason', m.status_reason, 'channel', m.channel,
             'recipient', m.recipient, 'sender', m.sender, 'subject', m.subject,
             'classification', m.classification, 'crmDraftId', m.crm_draft_id, 'crmEnquiryId', m.crm_enquiry_id,
             'receivedAt', m.received_at,
             'audit', (SELECT COALESCE(jsonb_agg(jsonb_build_object('action', a.action, 'detail', a.detail, 'at', a.created_at) ORDER BY a.created_at), '[]')
                       FROM lead_ingest.audit_logs a WHERE a.message_id = m.id))
           FROM lead_ingest.inbound_messages m WHERE m.id = $1"#,
    )
    .bind(&id)
    .fetch_optional(&s.db)
    .await
    .ok()
    .flatten();
    match msg {
        Some(v) => Json(v).into_response(),
        None => (StatusCode::NOT_FOUND, Json(json!({"error": "not_found"}))).into_response(),
    }
}
