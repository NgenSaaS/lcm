//! Tenant resolution, idempotent ingest, and async deep-parse persistence.

use crate::extract::run_extraction_pipeline;
use crate::schema::{InboundChannelMessage, ParsedEnquiryFields, SourceChannel};
use anyhow::{Context, Result};
use lcm_tenant::DEFAULT_TENANT_ID;
use serde_json::{json, Value};
use sqlx::PgPool;
use uuid::Uuid;

#[derive(Debug, Clone)]
pub struct IngestOutcome {
    pub inbound_id: String,
    pub tenant_id: String,
    pub duplicate: bool,
    pub channel: SourceChannel,
}

/// Resolve the receiving tenant for an inbound message.
///
/// Security finding H5: the routing table (DID / WhatsApp business number / inbound address) is
/// the only trusted source in production. Payload `tenantSlug` hints and Host subdomains are
/// caller-controlled, so they are honoured only outside production (local testing). Unrouted
/// messages return `Ok(None)` in production instead of silently landing in the default tenant.
pub async fn resolve_tenant_id(
    db: &PgPool,
    channel: SourceChannel,
    routing_key: Option<&str>,
    tenant_slug_hint: Option<&str>,
    host_slug: Option<&str>,
) -> Result<Option<String>> {
    let production = std::env::var("ENVIRONMENT").unwrap_or_default() == "production";
    resolve_tenant_id_with_policy(
        db,
        channel,
        routing_key,
        tenant_slug_hint,
        host_slug,
        production,
    )
    .await
}

pub async fn resolve_tenant_id_with_policy(
    db: &PgPool,
    channel: SourceChannel,
    routing_key: Option<&str>,
    tenant_slug_hint: Option<&str>,
    host_slug: Option<&str>,
    production: bool,
) -> Result<Option<String>> {
    // 1) Routing table: exact channel + key, then channel=any (trusted, operator-managed).
    if let Some(key) = routing_key.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(id) = lookup_routing_key(db, channel, key).await? {
            return Ok(Some(id));
        }
    }
    if production {
        return Ok(None);
    }

    // 2) Dev/test only: explicit slug in payload, then Host subdomain.
    for slug in [tenant_slug_hint, host_slug].into_iter().flatten() {
        let slug = slug.trim();
        if slug.is_empty() {
            continue;
        }
        if let Some(id) = lookup_tenant_by_slug(db, slug).await? {
            return Ok(Some(id));
        }
    }
    Ok(Some(DEFAULT_TENANT_ID.to_string()))
}

async fn lookup_routing_key(
    db: &PgPool,
    channel: SourceChannel,
    key: &str,
) -> Result<Option<String>> {
    let normalized = normalize_routing_key(key);
    if let Some(id) = lookup_route(db, channel.as_str(), &normalized).await? {
        return Ok(Some(id));
    }
    if let Some(id) = lookup_route(db, "any", &normalized).await? {
        return Ok(Some(id));
    }
    if normalized != key {
        if let Some(id) = lookup_route(db, channel.as_str(), key).await? {
            return Ok(Some(id));
        }
    }
    let digits: String = key.chars().filter(|c| c.is_ascii_digit()).collect();
    if !digits.is_empty() {
        if let Some(id) = lookup_route(db, channel.as_str(), &digits).await? {
            return Ok(Some(id));
        }
        if let Some(id) = lookup_route(db, "any", &digits).await? {
            return Ok(Some(id));
        }
    }
    Ok(None)
}

fn normalize_routing_key(key: &str) -> String {
    let t = key.trim().to_lowercase();
    if t.contains('@') {
        return t;
    }
    let digits: String = t
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == '+')
        .collect();
    if digits.starts_with('+') {
        digits
    } else if digits.len() >= 10 {
        format!("+{digits}")
    } else {
        t
    }
}

async fn lookup_tenant_by_slug(db: &PgPool, slug: &str) -> Result<Option<String>> {
    let row: Option<(String,)> =
        sqlx::query_as("SELECT id FROM tenants WHERE lower(slug) = lower($1) LIMIT 1")
            .bind(slug)
            .fetch_optional(db)
            .await
            .context("tenant slug lookup")?;
    Ok(row.map(|r| r.0))
}

async fn lookup_route(db: &PgPool, channel: &str, routing_key: &str) -> Result<Option<String>> {
    let row: Option<(String,)> = sqlx::query_as(
        r#"SELECT tenant_id FROM tenant_inbound_routes
           WHERE active = true AND channel = $1 AND lower(routing_key) = lower($2)
           LIMIT 1"#,
    )
    .bind(channel)
    .bind(routing_key)
    .fetch_optional(db)
    .await
    .context("inbound route lookup")?;
    Ok(row.map(|r| r.0))
}

/// Fast path: insert raw transaction log (idempotent on provider message id) and mark queued.
pub async fn ingest_raw_message(
    db: &PgPool,
    tenant_id: &str,
    msg: &InboundChannelMessage,
) -> Result<IngestOutcome> {
    // Idempotency: if provider message already stored for tenant, return existing.
    if let Some(pmid) = msg
        .provider_message_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let existing: Option<(String,)> = sqlx::query_as(
            r#"SELECT id FROM inbound_messages
               WHERE tenant_id = $1 AND provider = $2 AND provider_message_id = $3
               LIMIT 1"#,
        )
        .bind(tenant_id)
        .bind(&msg.provider)
        .bind(pmid)
        .fetch_optional(db)
        .await?;
        if let Some((id,)) = existing {
            return Ok(IngestOutcome {
                inbound_id: id,
                tenant_id: tenant_id.to_string(),
                duplicate: true,
                channel: msg.channel,
            });
        }
    }

    let id = format!("inb_{}", Uuid::new_v4().simple());
    let from_email = if msg.sender_identifier.contains('@') {
        Some(msg.sender_identifier.as_str())
    } else {
        None
    };

    sqlx::query(
        r#"INSERT INTO inbound_messages (
            id, tenant_id, message_id, from_email, subject, body_text, parse_status,
            channel, provider, provider_message_id, sender_identifier, sender_name,
            routing_key, raw_payload, created_at
        ) VALUES (
            $1,$2,$3,$4,$5,$6,'queued',
            $7,$8,$9,$10,$11,$12,$13, NOW()
        )"#,
    )
    .bind(&id)
    .bind(tenant_id)
    .bind(msg.provider_message_id.as_deref())
    .bind(from_email)
    .bind(msg.subject.as_deref())
    .bind(&msg.body_text)
    .bind(msg.channel.as_str())
    .bind(&msg.provider)
    .bind(msg.provider_message_id.as_deref())
    .bind(&msg.sender_identifier)
    .bind(msg.sender_name.as_deref())
    .bind(msg.routing_key.as_deref())
    .bind(&msg.raw_payload)
    .execute(db)
    .await
    .context("insert inbound_messages")?;

    Ok(IngestOutcome {
        inbound_id: id,
        tenant_id: tenant_id.to_string(),
        duplicate: false,
        channel: msg.channel,
    })
}

/// Claim a queued message, run extraction, write parsed_json + enquiry draft.
pub async fn claim_and_parse_message(db: &PgPool, inbound_id: &str) -> Result<Option<String>> {
    #[allow(clippy::type_complexity)]
    let row: Option<(
        String,
        String,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<Value>,
    )> = sqlx::query_as(
        r#"UPDATE inbound_messages
           SET parse_status = 'parsing'
           WHERE id = $1 AND parse_status IN ('received', 'queued')
           RETURNING id, tenant_id, channel, sender_identifier, sender_name, subject, body_text, raw_payload"#,
    )
    .bind(inbound_id)
    .fetch_optional(db)
    .await
    .context("claim inbound message")?;

    let Some((id, tenant_id, channel, sender_id, sender_name, subject, body, raw)) = row else {
        return Ok(None);
    };

    let channel = match channel.as_str() {
        "whatsapp" => SourceChannel::WhatsApp,
        "sms" => SourceChannel::Sms,
        _ => SourceChannel::Email,
    };

    let msg = InboundChannelMessage {
        channel,
        provider: channel.provider().to_string(),
        provider_message_id: None,
        sender_identifier: sender_id.unwrap_or_default(),
        sender_name,
        subject,
        body_text: body.unwrap_or_default(),
        routing_key: None,
        tenant_slug_hint: None,
        raw_payload: raw.unwrap_or(json!({})),
    };

    let parsed = run_extraction_pipeline(&msg).await;
    let draft_id = persist_parsed(db, &tenant_id, &id, &msg, &parsed).await?;
    Ok(Some(draft_id))
}

async fn persist_parsed(
    db: &PgPool,
    tenant_id: &str,
    inbound_id: &str,
    msg: &InboundChannelMessage,
    parsed: &ParsedEnquiryFields,
) -> Result<String> {
    let parsed_json = serde_json::to_value(parsed)?;
    sqlx::query(
        r#"UPDATE inbound_messages
           SET parse_status = 'parsed', parsed_json = $2, body_text = COALESCE(body_text, $3),
               error_message = NULL
           WHERE id = $1"#,
    )
    .bind(inbound_id)
    .bind(&parsed_json)
    .bind(&msg.body_text)
    .execute(db)
    .await?;

    let draft_id = format!("edft_{}", Uuid::new_v4().simple());
    let proposed = json!({
        "fromEmail": parsed.contact_email,
        "contactPhone": parsed.contact_phone,
        "customerName": parsed.customer_name,
        "requirementIntent": parsed.requirement_intent,
        "targetLocation": parsed.target_location,
        "quantity": parsed.quantity,
        "urgency": parsed.urgency,
        "subject": msg.subject,
        "notes": parsed.notes,
        "source": format!("{}_inbound", msg.channel.as_str()),
        "channel": msg.channel.as_str(),
        "senderIdentifier": msg.sender_identifier,
        "extractor": parsed.extractor,
        "confidence": parsed.confidence,
        "needsHumanReview": parsed.needs_human_review,
        "inboundMessageId": inbound_id,
    });

    sqlx::query(
        r#"INSERT INTO enquiry_drafts (id, tenant_id, source_message_id, proposed_json, status, created_at)
           VALUES ($1, $2, $3, $4, 'PENDING_REVIEW', NOW())"#,
    )
    .bind(&draft_id)
    .bind(tenant_id)
    .bind(inbound_id)
    .bind(&proposed)
    .execute(db)
    .await
    .context("insert enquiry_draft")?;

    Ok(draft_id)
}

/// Mark message failed (worker / spawn error path).
pub async fn mark_parse_failed(db: &PgPool, inbound_id: &str, err: &str) -> Result<()> {
    let _ = sqlx::query(
        r#"UPDATE inbound_messages
           SET parse_status = 'failed', error_message = $2
           WHERE id = $1"#,
    )
    .bind(inbound_id)
    .bind(err.chars().take(500).collect::<String>())
    .execute(db)
    .await?;
    Ok(())
}

#[cfg(test)]
mod routing_tests {
    use super::*;

    async fn pool() -> Option<PgPool> {
        let url = std::env::var("DATABASE_URL").ok()?;
        let pool = PgPool::connect(&url).await.ok()?;
        let ready: bool =
            sqlx::query_scalar("SELECT to_regclass('public.tenant_inbound_routes') IS NOT NULL")
                .fetch_one(&pool)
                .await
                .unwrap_or(false);
        ready.then_some(pool)
    }

    #[tokio::test]
    async fn production_trusts_only_the_routing_table() {
        let Some(db) = pool().await else {
            assert!(
                std::env::var("LCM_REQUIRE_DB_TESTS").ok().as_deref() != Some("1"),
                "DB required"
            );
            return;
        };
        let tag = &Uuid::new_v4().simple().to_string()[..10];
        let (tid, slug) = (format!("t_rt_{tag}"), format!("rt-{tag}"));
        sqlx::query("INSERT INTO tenants (id, slug, name, created_at) VALUES ($1,$2,$2,NOW())")
            .bind(&tid)
            .bind(&slug)
            .execute(&db)
            .await
            .unwrap();
        let did = format!(
            "+9180{}",
            tag.chars()
                .filter(|c| c.is_ascii_digit())
                .collect::<String>()
        );
        sqlx::query(
            "INSERT INTO tenant_inbound_routes (id, tenant_id, channel, routing_key) VALUES ($1,$2,'sms',$3)",
        )
        .bind(format!("tir_{tag}"))
        .bind(&tid)
        .bind(&did)
        .execute(&db)
        .await
        .unwrap();

        let routed =
            resolve_tenant_id_with_policy(&db, SourceChannel::Sms, Some(&did), None, None, true)
                .await
                .unwrap();
        assert_eq!(routed.as_deref(), Some(tid.as_str()));

        // A payload slug hint must not route a message in production…
        let hinted = resolve_tenant_id_with_policy(
            &db,
            SourceChannel::Sms,
            Some("+10000"),
            Some(&slug),
            None,
            true,
        )
        .await
        .unwrap();
        assert_eq!(
            hinted, None,
            "payload tenantSlug must not be trusted in production"
        );
        // …and unknown routes are not dumped into the default tenant.
        let unknown =
            resolve_tenant_id_with_policy(&db, SourceChannel::Sms, None, None, None, true)
                .await
                .unwrap();
        assert_eq!(unknown, None);

        // Dev keeps the convenience fallbacks.
        let dev =
            resolve_tenant_id_with_policy(&db, SourceChannel::Sms, None, Some(&slug), None, false)
                .await
                .unwrap();
        assert_eq!(dev.as_deref(), Some(tid.as_str()));
    }
}
