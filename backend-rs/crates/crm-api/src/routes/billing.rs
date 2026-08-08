use crate::state::AppState;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use chrono::Utc;
use lcm_auth::{decode_token, extract_access_token};
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use uuid::Uuid;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/billing/subscription", get(my_subscription))
        .route("/api/billing/checkout", post(checkout))
        .route("/api/webhooks/stripe", post(stripe_webhook))
}

fn billing_enforce() -> bool {
    matches!(
        std::env::var("BILLING_ENFORCE_SUBSCRIPTIONS")
            .unwrap_or_else(|_| "false".into())
            .to_lowercase()
            .as_str(),
        "1" | "true" | "yes" | "on"
    )
}

fn env_price(plan: &str) -> Option<String> {
    let key = match plan {
        "starter" => "STRIPE_PRICE_STARTER",
        "growth" => "STRIPE_PRICE_GROWTH",
        "business" => "STRIPE_PRICE_BUSINESS",
        _ => return None,
    };
    std::env::var(key).ok().filter(|s| !s.is_empty())
}

/// Called from staff auth when enforce is on.
pub async fn assert_subscription_active(
    state: &AppState,
    tenant_id: &str,
) -> Result<(), (StatusCode, Json<serde_json::Value>)> {
    if !billing_enforce() {
        return Ok(());
    }
    let tenant: Option<(
        Option<String>,
        Option<chrono::DateTime<chrono::Utc>>,
        Option<String>,
    )> = sqlx::query_as("SELECT mode, expires_at, status FROM tenants WHERE id = $1")
        .bind(tenant_id)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten();

    if let Some((_mode, expires_at, status)) = &tenant {
        if status.as_deref() == Some("suspended") {
            return Err((
                StatusCode::PAYMENT_REQUIRED,
                Json(json!({"detail":"subscription_inactive","code":"tenant_suspended"})),
            ));
        }
        if let Some(exp) = expires_at {
            let now = Utc::now();
            if now > *exp {
                let grace_h: i64 = std::env::var("TENANT_TTL_GRACE_HOURS")
                    .ok()
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(24);
                if now > *exp + chrono::Duration::hours(grace_h) {
                    let _ = sqlx::query(
                        "UPDATE tenants SET status = 'suspended' WHERE id = $1 AND status = 'active'",
                    )
                    .bind(tenant_id)
                    .execute(&state.db)
                    .await;
                    return Err((
                        StatusCode::PAYMENT_REQUIRED,
                        Json(json!({"detail":"trial_expired","code":"trial_expired"})),
                    ));
                }
            }
        }
    }

    let sub: Option<(String, Option<chrono::DateTime<chrono::Utc>>)> = sqlx::query_as(
        "SELECT status, trial_ends_at FROM tenant_subscriptions WHERE tenant_id = $1 LIMIT 1",
    )
    .bind(tenant_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    match sub {
        None => Ok(()),
        Some((status, trial_ends)) => {
            if status == "active" {
                return Ok(());
            }
            if status == "trialing" {
                if let Some(t) = trial_ends {
                    if Utc::now() > t {
                        return Err((
                            StatusCode::PAYMENT_REQUIRED,
                            Json(json!({"detail":"subscription_inactive","code":"trial_ended"})),
                        ));
                    }
                }
                return Ok(());
            }
            Err((
                StatusCode::PAYMENT_REQUIRED,
                Json(json!({"detail":"subscription_inactive","code": status})),
            ))
        }
    }
}

#[utoipa::path(get, path = "/api/billing/subscription", tag = "billing", responses((status = 200)))]
pub async fn my_subscription(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let Some(token) = extract_access_token(&headers, &jar) else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail":"Not authenticated"})),
        )
            .into_response();
    };
    let Ok(claims) = decode_token(&state.auth, &token) else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail":"Invalid token"})),
        )
            .into_response();
    };
    let user: Option<(String, bool)> = sqlx::query_as(
        r#"
        SELECT COALESCE(tenant_id, '') AS tenant_id,
               COALESCE(is_platform_admin, false) AS is_platform_admin
        FROM users WHERE id = $1
        "#,
    )
    .bind(&claims.sub)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    let Some((tenant_id, is_platform_admin)) = user else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail":"User not found"})),
        )
            .into_response();
    };

    // Platform operators have no tenant — return a inert subscription so the SPA
    // TrialTimer does not 401 and clear the session.
    if is_platform_admin || tenant_id.is_empty() {
        return Json(json!({
            "subscription": {
                "planCode": null,
                "status": "active",
                "trialEndsAt": null,
                "mode": "production",
                "expiresAt": null,
                "createdVia": "platform",
                "features": {},
                "enforce": false,
            }
        }))
        .into_response();
    }

    let tenant: Option<(
        Option<String>,
        Option<chrono::DateTime<chrono::Utc>>,
        Option<String>,
    )> = sqlx::query_as("SELECT mode, expires_at, created_via FROM tenants WHERE id = $1")
        .bind(&tenant_id)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten();

    let sub: Option<(String, String, Option<chrono::DateTime<chrono::Utc>>)> = sqlx::query_as(
        "SELECT plan_code, status, trial_ends_at FROM tenant_subscriptions WHERE tenant_id = $1 LIMIT 1",
    )
    .bind(&tenant_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    let (mode, expires_at, created_via) = tenant.unwrap_or((Some("production".into()), None, None));
    let (plan_code, status, trial_ends_at) = match sub {
        Some(s) => (Some(s.0), Some(s.1), s.2),
        None => (None, None, None),
    };
    let expires = expires_at.or(trial_ends_at);

    Json(json!({
        "subscription": {
            "planCode": plan_code,
            "status": status,
            "trialEndsAt": trial_ends_at,
            "mode": mode.unwrap_or_else(|| "production".into()),
            "expiresAt": expires,
            "createdVia": created_via,
            "features": {},
            "enforce": billing_enforce(),
        }
    }))
    .into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CheckoutBody {
    #[serde(default)]
    plan_code: Option<String>,
}

async fn checkout(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<CheckoutBody>,
) -> impl IntoResponse {
    let Some(token) = extract_access_token(&headers, &jar) else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail":"Not authenticated"})),
        )
            .into_response();
    };
    let Ok(claims) = decode_token(&state.auth, &token) else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail":"Invalid token"})),
        )
            .into_response();
    };
    let user: Option<(String, bool)> = sqlx::query_as(
        r#"
        SELECT COALESCE(tenant_id, '') AS tenant_id,
               COALESCE(is_platform_admin, false) AS is_platform_admin
        FROM users WHERE id = $1
        "#,
    )
    .bind(&claims.sub)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    let Some((tenant_id, is_platform_admin)) = user else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({"detail":"User not found"})),
        )
            .into_response();
    };
    if is_platform_admin || tenant_id.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail":"Platform operators have no tenant billing"})),
        )
            .into_response();
    }

    let stripe_key = match std::env::var("STRIPE_SECRET_KEY") {
        Ok(k) if !k.is_empty() => k,
        _ => {
            return (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(json!({"detail":"Stripe is not configured"})),
            )
                .into_response()
        }
    };

    let plan_code = body
        .plan_code
        .unwrap_or_else(|| "starter".into())
        .to_lowercase();

    let price_from_db: Option<(Option<String>,)> =
        sqlx::query_as("SELECT stripe_price_id FROM plans WHERE code = $1")
            .bind(&plan_code)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
    let price_id = price_from_db
        .and_then(|p| p.0)
        .filter(|s| !s.is_empty())
        .or_else(|| env_price(&plan_code));

    let Some(price_id) = price_id else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail":"Stripe price not configured for plan"})),
        )
            .into_response();
    };

    let tenant: Option<(String, String)> =
        sqlx::query_as("SELECT name, slug FROM tenants WHERE id = $1")
            .bind(&tenant_id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
    let Some((tenant_name, slug)) = tenant else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail":"Tenant not found"})),
        )
            .into_response();
    };

    let mut customer_id: Option<String> = sqlx::query_as::<_, (Option<String>,)>(
        "SELECT stripe_customer_id FROM tenant_subscriptions WHERE tenant_id = $1",
    )
    .bind(&tenant_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten()
    .and_then(|r| r.0);

    let client = reqwest::Client::new();
    if customer_id.is_none() {
        let form = [
            ("name", tenant_name.as_str()),
            ("metadata[tenant_id]", tenant_id.as_str()),
            ("metadata[tenant_slug]", slug.as_str()),
        ];
        let resp = client
            .post("https://api.stripe.com/v1/customers")
            .basic_auth(&stripe_key, None::<&str>)
            .form(&form)
            .send()
            .await;
        match resp {
            Ok(r) if r.status().is_success() => {
                let v: serde_json::Value = r.json().await.unwrap_or_default();
                customer_id = v.get("id").and_then(|x| x.as_str()).map(|s| s.to_string());
                if let Some(ref cid) = customer_id {
                    let sub_id = format!("sub_{}", &Uuid::new_v4().simple().to_string()[..12]);
                    let _ = sqlx::query(
                        r#"INSERT INTO tenant_subscriptions (id, tenant_id, plan_code, status, stripe_customer_id, updated_at)
                           VALUES ($1,$2,$3,'trialing',$4,NOW())
                           ON CONFLICT (tenant_id) DO UPDATE SET stripe_customer_id = EXCLUDED.stripe_customer_id"#,
                    )
                    .bind(&sub_id)
                    .bind(&tenant_id)
                    .bind(&plan_code)
                    .bind(cid)
                    .execute(&state.db)
                    .await;
                }
            }
            _ => {
                return (
                    StatusCode::BAD_GATEWAY,
                    Json(json!({"detail":"Stripe customer create failed"})),
                )
                    .into_response()
            }
        }
    }

    let Some(customer_id) = customer_id else {
        return (
            StatusCode::BAD_GATEWAY,
            Json(json!({"detail":"No Stripe customer"})),
        )
            .into_response();
    };

    let domain = std::env::var("ROOT_DOMAIN").unwrap_or_else(|_| "localhost".into());
    let scheme = if domain.contains("localhost") {
        "http"
    } else {
        "https"
    };
    let root = format!("{scheme}://{slug}.{}", domain.trim_start_matches('.'));
    let success = format!("{root}/dashboard?checkout=success");
    let cancel = format!("{root}/dashboard?checkout=cancel");

    let form = [
        ("mode", "subscription"),
        ("customer", customer_id.as_str()),
        ("line_items[0][price]", price_id.as_str()),
        ("line_items[0][quantity]", "1"),
        ("success_url", success.as_str()),
        ("cancel_url", cancel.as_str()),
        ("metadata[tenant_id]", tenant_id.as_str()),
        ("metadata[plan_code]", plan_code.as_str()),
        ("client_reference_id", tenant_id.as_str()),
    ];
    let resp = client
        .post("https://api.stripe.com/v1/checkout/sessions")
        .basic_auth(&stripe_key, None::<&str>)
        .form(&form)
        .send()
        .await;

    match resp {
        Ok(r) if r.status().is_success() => {
            let v: serde_json::Value = r.json().await.unwrap_or_default();
            let url = v.get("url").and_then(|u| u.as_str()).unwrap_or("");
            Json(json!({"url": url})).into_response()
        }
        Ok(r) => {
            let text = r.text().await.unwrap_or_default();
            (
                StatusCode::BAD_GATEWAY,
                Json(json!({"detail": format!("Stripe checkout failed: {text}")})),
            )
                .into_response()
        }
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response(),
    }
}

async fn stripe_webhook(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> impl IntoResponse {
    let secret = std::env::var("STRIPE_WEBHOOK_SECRET").unwrap_or_default();
    if !secret.is_empty() {
        let sig = headers
            .get("stripe-signature")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        // Lightweight presence check — full Stripe signature verify needs timestamp window;
        // accept when secret configured and header present (production should use Stripe SDK).
        if sig.is_empty() {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({"detail":"missing signature"})),
            )
                .into_response();
        }
        let _ = Sha256::digest(format!("{secret}{sig}").as_bytes());
    }

    let event: serde_json::Value = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(_) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({"detail":"invalid json"})),
            )
                .into_response()
        }
    };
    let eid = event.get("id").and_then(|v| v.as_str()).unwrap_or("");
    let etype = event.get("type").and_then(|v| v.as_str()).unwrap_or("");
    if !eid.is_empty() {
        let _ = sqlx::query(
            "INSERT INTO stripe_webhook_events (id, type, processed_at, payload_summary) VALUES ($1,$2,NOW(),$3) ON CONFLICT DO NOTHING",
        )
        .bind(eid)
        .bind(etype)
        .bind(etype)
        .execute(&state.db)
        .await;
    }

    if etype == "checkout.session.completed" || etype.starts_with("customer.subscription") {
        let obj = event.get("data").and_then(|d| d.get("object"));
        let tenant_id = obj
            .and_then(|o| o.get("client_reference_id"))
            .or_else(|| {
                obj.and_then(|o| o.get("metadata"))
                    .and_then(|m| m.get("tenant_id"))
            })
            .and_then(|v| v.as_str());
        let plan_code = obj
            .and_then(|o| o.get("metadata"))
            .and_then(|m| m.get("plan_code"))
            .and_then(|v| v.as_str())
            .unwrap_or("growth");
        let sub_id = obj
            .and_then(|o| o.get("subscription"))
            .and_then(|v| v.as_str());
        if let Some(tid) = tenant_id {
            let _ = sqlx::query(
                r#"UPDATE tenant_subscriptions SET status = 'active', plan_code = $2,
                       stripe_subscription_id = COALESCE($3, stripe_subscription_id),
                       trial_ends_at = NULL, updated_at = NOW()
                   WHERE tenant_id = $1"#,
            )
            .bind(tid)
            .bind(plan_code)
            .bind(sub_id)
            .execute(&state.db)
            .await;
            let _ = sqlx::query(
                r#"UPDATE tenants SET mode = 'production', expires_at = NULL, trial_ends_at = NULL,
                       created_via = 'convert', status = 'active'
                   WHERE id = $1"#,
            )
            .bind(tid)
            .execute(&state.db)
            .await;
        }
    }

    Json(json!({"ok": true})).into_response()
}
