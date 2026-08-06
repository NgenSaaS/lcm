//! Razorpay freight payment links + webhook.

use crate::routes::accounting_enqueue::{maybe_enqueue_invoice, SyncTrigger};
use crate::routes::staff::require_staff;
use crate::state::AppState;
use axum::body::Bytes;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::post;
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use lcm_integrations::RazorpayClient;
use serde_json::json;
use uuid::Uuid;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/invoices/{id}/payment-link", post(staff_payment_link))
        .route("/api/payments/webhooks/razorpay", post(razorpay_webhook))
}

pub async fn create_link_for_invoice(
    db: &sqlx::PgPool,
    invoice_id: &str,
    tenant_id: &str,
    actor_user_id: Option<&str>,
) -> Result<(String, String, f64, String, String, String), (StatusCode, String)> {
    let inv = sqlx::query_as::<
        _,
        (
            String,
            Option<String>,
            Option<f64>,
            Option<f64>,
            Option<f64>,
            Option<String>,
            Option<String>,
        ),
    >(
        r#"SELECT id, invoice_id, total_amount::float8, paid_amount::float8, due_amount::float8,
                  currency_code, payment_status_code
           FROM invoices WHERE id = $1 AND tenant_id = $2"#,
    )
    .bind(invoice_id)
    .bind(tenant_id)
    .fetch_optional(db)
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
    .ok_or((StatusCode::NOT_FOUND, "Invoice not found".into()))?;

    let (id, invoice_label, total, paid, due, currency, pay_status) = inv;
    if pay_status.as_deref() == Some("Paid") {
        return Err((StatusCode::BAD_REQUEST, "Invoice is already paid".into()));
    }
    let total = total.unwrap_or(0.0);
    let paid = paid.unwrap_or(0.0);
    let due = due.unwrap_or(0.0);
    let amount = if due > 0.0 {
        due
    } else {
        (total - paid).max(0.0)
    };
    if amount <= 0.0 {
        return Err((
            StatusCode::BAD_REQUEST,
            "Invoice has no outstanding amount to collect".into(),
        ));
    }
    let amount_minor = (amount * 100.0).round() as i64;
    if amount_minor < 100 {
        return Err((
            StatusCode::BAD_REQUEST,
            "Amount too small for Razorpay (minimum 1.00)".into(),
        ));
    }
    let currency = currency.unwrap_or_else(|| "INR".into()).to_uppercase();
    let client =
        RazorpayClient::from_env().map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
    let intent_id = format!("fpi_{}", Uuid::new_v4().simple());
    let desc = format!("Invoice {}", invoice_label.as_deref().unwrap_or(&id));
    let notes = json!({
        "invoice_id": id,
        "tenant_id": tenant_id,
        "lcm_intent_id": intent_id,
    });
    let link = client
        .create_payment_link(
            amount_minor,
            &currency,
            &desc,
            &intent_id[..intent_id.len().min(40)],
            notes,
        )
        .await
        .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
    let payment_url = link.short_url.or(link.url).unwrap_or_default();
    let status = link.status.unwrap_or_else(|| "created".into());
    sqlx::query(
        r#"INSERT INTO freight_payment_intents
           (id, tenant_id, invoice_id, provider, provider_ref, amount, currency, status, payment_url, created_at)
           VALUES ($1,$2,$3,'razorpay',$4,$5,$6,$7,$8,NOW())"#,
    )
    .bind(&intent_id)
    .bind(tenant_id)
    .bind(&id)
    .bind(&link.id)
    .bind(amount)
    .bind(&currency)
    .bind(&status)
    .bind(&payment_url)
    .execute(db)
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    let _ = actor_user_id;
    Ok((intent_id, payment_url, amount, currency, status, link.id))
}

async fn staff_payment_link(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    match create_link_for_invoice(&state.db, &id, &user.tenant_id, Some(&user.id)).await {
        Ok((intent_id, url, amount, currency, status, provider_ref)) => Json(json!({
            "id": intent_id,
            "invoiceId": id,
            "paymentUrl": url,
            "amount": amount,
            "currency": currency,
            "status": status,
            "provider": "razorpay",
            "providerRef": provider_ref
        }))
        .into_response(),
        Err((code, detail)) => (code, Json(json!({"detail": detail}))).into_response(),
    }
}

async fn razorpay_webhook(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> impl IntoResponse {
    let sig = headers
        .get("X-Razorpay-Signature")
        .or_else(|| headers.get("x-razorpay-signature"))
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let client = match RazorpayClient::from_env() {
        Ok(c) => c,
        Err(_) => {
            // Allow ingest without keys only in non-production for local tests
            if state.environment == "production" {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({"detail": "Razorpay not configured"})),
                )
                    .into_response();
            }
            return Json(json!({"ok": true, "ignored": "not configured"})).into_response();
        }
    };
    if state.environment == "production" && !client.verify_webhook(&body, sig) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail": "Invalid signature"})),
        )
            .into_response();
    }
    let payload: serde_json::Value = serde_json::from_slice(&body).unwrap_or(json!({}));
    let event = payload
        .pointer("/event")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_lowercase();
    let paid_like = event.contains("paid") || event.contains("captured");
    if !paid_like {
        return Json(json!({"ok": true, "ignoredEvent": event})).into_response();
    }
    let intent_id = payload
        .pointer("/payload/payment_link/entity/notes/lcm_intent_id")
        .or_else(|| payload.pointer("/payload/payment/entity/notes/lcm_intent_id"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let provider_ref = payload
        .pointer("/payload/payment_link/entity/id")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let intent = if let Some(id) = intent_id {
        sqlx::query_as::<_, (String, String, String, f64, String, String)>(
            "SELECT id, tenant_id, invoice_id, amount::float8, currency, status FROM freight_payment_intents WHERE id = $1",
        )
        .bind(id)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten()
    } else if let Some(pref) = provider_ref.clone() {
        sqlx::query_as::<_, (String, String, String, f64, String, String)>(
            "SELECT id, tenant_id, invoice_id, amount::float8, currency, status FROM freight_payment_intents WHERE provider_ref = $1",
        )
        .bind(pref)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten()
    } else {
        None
    };

    let Some((iid, tid, invoice_id, amount, _currency, status)) = intent else {
        return Json(json!({"ok": true, "matched": false})).into_response();
    };
    if status == "paid" {
        return Json(json!({"ok": true, "alreadyPaid": true, "invoiceId": invoice_id}))
            .into_response();
    }

    let _ = sqlx::query(
        "UPDATE freight_payment_intents SET status = 'paid', paid_at = NOW(), provider_ref = COALESCE($2, provider_ref) WHERE id = $1",
    )
    .bind(&iid)
    .bind(provider_ref.as_deref())
    .execute(&state.db)
    .await;

    let _ = sqlx::query(
        r#"UPDATE invoices SET
            paid_amount = COALESCE(paid_amount,0) + $3,
            due_amount = GREATEST(0, ROUND((COALESCE(total_amount,0) - (COALESCE(paid_amount,0) + $3))::numeric, 2)),
            payment_status_code = CASE
              WHEN (COALESCE(total_amount,0) - (COALESCE(paid_amount,0) + $3)) <= 0.009 THEN 'Paid'
              ELSE payment_status_code END,
            payment_method = 'Razorpay'
           WHERE id = $1 AND tenant_id = $2"#,
    )
    .bind(&invoice_id)
    .bind(&tid)
    .bind(amount)
    .execute(&state.db)
    .await;

    let _ = maybe_enqueue_invoice(
        &state.db,
        &invoice_id,
        &tid,
        SyncTrigger::Paid,
        Some(json!({
            "paymentIntentId": iid,
            "amount": amount,
            "currency": _currency,
        })),
    )
    .await;

    Json(json!({"ok": true, "matched": true, "invoiceId": invoice_id})).into_response()
}
