//! Inbound webhook handlers — Brevo email + Exotel WhatsApp/SMS.
//!
//! Fast path returns HTTP 200 within gateway timeout budgets; deep parsing runs
//! asynchronously via Tokio spawn + Redis stream (`lcm.inbound.parse`).

use crate::middleware_layer::client_ip;
use crate::state::AppState;
use axum::body::Bytes;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::post;
use axum::{Json, Router};
use lcm_inbound::channels::form_body_to_json;
use lcm_inbound::security::{extract_presented_token, verify_inbound_request, InboundAuthConfig};
use lcm_inbound::{
    claim_and_parse_message, ingest_raw_message, mark_parse_failed, parse_email_payload,
    parse_sms_payload, parse_whatsapp_payload, resolve_tenant_id, SourceChannel,
};
use lcm_kafka::{EventPublisher, TOPIC_INBOUND};
use lcm_tenant::resolve_slug_from_headers;
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::OnceLock;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/webhooks/inbound/email", post(inbound_email))
        .route("/api/v1/webhooks/inbound/whatsapp", post(inbound_whatsapp))
        .route("/api/v1/webhooks/inbound/sms", post(inbound_sms))
        // Legacy Brevo path kept for existing dashboard configs.
        .route("/api/app/inbound/brevo", post(inbound_email))
}

#[derive(Debug, Deserialize)]
pub struct TokenQuery {
    pub token: Option<String>,
}

fn auth_config() -> &'static InboundAuthConfig {
    static CFG: OnceLock<InboundAuthConfig> = OnceLock::new();
    CFG.get_or_init(InboundAuthConfig::from_env)
}

fn trust_xff() -> bool {
    std::env::var("TRUST_FORWARDED_FOR")
        .map(|v| v == "true" || v == "1")
        .unwrap_or_else(|_| std::env::var("ENVIRONMENT").unwrap_or_default() == "production")
}

fn authorize(headers: &HeaderMap, query: &TokenQuery) -> Result<(), (StatusCode, Json<Value>)> {
    let ip = client_ip(headers, trust_xff());
    let authz = headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok());
    let inbound = headers.get("x-inbound-token").and_then(|v| v.to_str().ok());
    let webhook = headers
        .get("x-webhook-token")
        .or_else(|| headers.get("x-brevo-signature"))
        .or_else(|| headers.get("x-exotel-signature"))
        .and_then(|v| v.to_str().ok());
    let presented = extract_presented_token(authz, inbound, webhook, query.token.as_deref());
    verify_inbound_request(auth_config(), &ip, presented.as_deref())
        .map_err(|e| (StatusCode::UNAUTHORIZED, Json(json!({"detail": e}))))
}

fn parse_body(headers: &HeaderMap, body: &Bytes) -> Result<Value, (StatusCode, Json<Value>)> {
    if body.is_empty() {
        return Ok(json!({}));
    }
    let ctype = headers
        .get(axum::http::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_lowercase();
    if ctype.contains("application/x-www-form-urlencoded") {
        let s = String::from_utf8_lossy(body);
        return Ok(form_body_to_json(&s));
    }
    match serde_json::from_slice::<Value>(body) {
        Ok(v) => Ok(v),
        Err(e) => {
            let s = String::from_utf8_lossy(body);
            if s.contains('=') && !s.trim_start().starts_with('{') {
                Ok(form_body_to_json(&s))
            } else {
                Err((
                    StatusCode::BAD_REQUEST,
                    Json(json!({"detail": format!("invalid JSON payload: {e}")})),
                ))
            }
        }
    }
}

async fn inbound_email(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<TokenQuery>,
    body: Bytes,
) -> impl IntoResponse {
    handle_inbound(state, headers, query, body, SourceChannel::Email).await
}

async fn inbound_whatsapp(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<TokenQuery>,
    body: Bytes,
) -> impl IntoResponse {
    handle_inbound(state, headers, query, body, SourceChannel::WhatsApp).await
}

async fn inbound_sms(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<TokenQuery>,
    body: Bytes,
) -> impl IntoResponse {
    handle_inbound(state, headers, query, body, SourceChannel::Sms).await
}

async fn handle_inbound(
    state: AppState,
    headers: HeaderMap,
    query: TokenQuery,
    body: Bytes,
    channel: SourceChannel,
) -> axum::response::Response {
    if let Err(e) = authorize(&headers, &query) {
        return e.into_response();
    }
    let payload = match parse_body(&headers, &body) {
        Ok(v) => v,
        Err(e) => return e.into_response(),
    };

    let msg = match channel {
        SourceChannel::Email => parse_email_payload(&payload),
        SourceChannel::WhatsApp => parse_whatsapp_payload(&payload),
        SourceChannel::Sms => parse_sms_payload(&payload),
    };
    let msg = match msg {
        Ok(m) => m,
        Err(e) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({"detail": e.to_string()})),
            )
                .into_response();
        }
    };

    let root_domain = std::env::var("ROOT_DOMAIN").unwrap_or_default();
    let host_slug = resolve_slug_from_headers(&headers, &root_domain);

    let tenant_id = match resolve_tenant_id(
        &state.db,
        channel,
        msg.routing_key.as_deref(),
        msg.tenant_slug_hint.as_deref(),
        host_slug.as_deref(),
    )
    .await
    {
        Ok(Some(id)) => id,
        Ok(None) => {
            // No trusted route for this DID / inbox: acknowledge so the provider does not retry
            // forever, but do not store or parse it under any tenant (finding H5).
            tracing::warn!(
                channel = channel.as_str(),
                routing_key = msg.routing_key.as_deref().unwrap_or(""),
                "inbound message has no tenant route; dropped"
            );
            return (
                StatusCode::OK,
                Json(json!({"status": "unrouted", "channel": channel.as_str()})),
            )
                .into_response();
        }
        Err(e) => {
            tracing::error!(error = %e, "tenant resolve failed");
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail": "tenant resolution failed"})),
            )
                .into_response();
        }
    };

    let outcome = match ingest_raw_message(&state.db, &tenant_id, &msg).await {
        Ok(o) => o,
        Err(e) => {
            // Unique violation from concurrent retry → treat as idempotent success.
            let msg_err = e.to_string();
            if msg_err.contains("uq_inbound_provider_message") || msg_err.contains("duplicate key")
            {
                return (
                    StatusCode::OK,
                    Json(json!({
                        "status": "duplicate",
                        "channel": channel.as_str(),
                    })),
                )
                    .into_response();
            }
            tracing::error!(error = %e, "inbound ingest failed");
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail": "ingest failed"})),
            )
                .into_response();
        }
    };

    if !outcome.duplicate {
        let enqueue = json!({
            "inboundId": outcome.inbound_id,
            "tenantId": outcome.tenant_id,
            "channel": channel.as_str(),
        });
        let _ = state
            .kafka
            .publish(TOPIC_INBOUND, Some(&outcome.inbound_id), enqueue)
            .await;

        // Always spawn local async parse so deep work never blocks the webhook thread,
        // even when Redis Streams / worker are unavailable (LocalBus).
        let db = state.db.clone();
        let inbound_id = outcome.inbound_id.clone();
        tokio::spawn(async move {
            match claim_and_parse_message(&db, &inbound_id).await {
                Ok(Some(draft_id)) => {
                    tracing::info!(%inbound_id, %draft_id, "inbound parsed");
                }
                Ok(None) => {
                    tracing::debug!(%inbound_id, "inbound already claimed/parsed");
                }
                Err(e) => {
                    tracing::error!(%inbound_id, error = %e, "inbound parse failed");
                    let _ = mark_parse_failed(&db, &inbound_id, &e.to_string()).await;
                }
            }
        });
    }

    (
        StatusCode::OK,
        Json(json!({
            "status": if outcome.duplicate { "duplicate" } else { "accepted" },
            "messageId": outcome.inbound_id,
            "channel": channel.as_str(),
            "duplicate": outcome.duplicate,
        })),
    )
        .into_response()
}
