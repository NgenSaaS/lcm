//! Self-serve sign-up for a 14-day sandbox workspace.
//!
//! 1. `POST /api/public/signup` stores a pending sign-up (token hashed, 48 h expiry) and e-mails a
//!    verification link through the platform Brevo account. Nothing is provisioned yet.
//! 2. `POST /api/public/signup/verify` consumes the token once and provisions the workspace with a
//!    temporary admin password that must be changed at first sign-in.
//!
//! Abuse limits: reserved and taken slugs are refused, at most 3 open sign-ups per e-mail address
//! per day, and the global per-IP rate limiter applies. Sign-up is off when
//! `SELF_SERVE_SIGNUP_ENABLED=false`, and in production when no platform mailer is configured.

use crate::brevo;
use crate::provision::{is_valid_tenant_slug, provision_tenant, tenant_login_url, ProvisionInput};
use crate::state::AppState;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::post;
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha256};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/public/signup", post(signup))
        .route("/api/public/signup/verify", post(verify))
}

const TOKEN_TTL_HOURS: i64 = 48;
const MAX_OPEN_PER_EMAIL: i64 = 3;

/// Sub-domains that must never become customer workspaces.
const RESERVED_SLUGS: &[&str] = &[
    "www",
    "api",
    "app",
    "admin",
    "platform",
    "portal",
    "mail",
    "smtp",
    "imap",
    "pop",
    "ftp",
    "docs",
    "help",
    "support",
    "status",
    "blog",
    "static",
    "assets",
    "cdn",
    "auth",
    "login",
    "signup",
    "register",
    "billing",
    "dashboard",
    "demo",
    "staging",
    "dev",
    "test",
    "internal",
    "root",
    "system",
    "security",
    "hooks",
    "webhooks",
    "ns1",
    "ns2",
    "mx",
];

fn err(status: StatusCode, detail: impl Into<String>) -> Response {
    (status, Json(json!({ "detail": detail.into() }))).into_response()
}

fn hash_token(t: &str) -> String {
    hex::encode(Sha256::digest(t.as_bytes()))
}

fn production() -> bool {
    std::env::var("ENVIRONMENT")
        .map(|e| e == "production")
        .unwrap_or(false)
}

fn enabled() -> bool {
    std::env::var("SELF_SERVE_SIGNUP_ENABLED")
        .map(|v| !matches!(v.trim(), "false" | "0" | "no"))
        .unwrap_or(true)
}

pub fn slug_problem(slug: &str) -> Option<&'static str> {
    if !is_valid_tenant_slug(slug) {
        return Some("Workspace address must be 2–63 lowercase letters, digits or hyphens, starting and ending with a letter or digit");
    }
    if RESERVED_SLUGS.contains(&slug) || slug.starts_with("xn--") {
        return Some("This workspace address is reserved. Choose another one.");
    }
    None
}

fn verify_url(token: &str) -> String {
    let base = std::env::var("APP_PUBLIC_URL")
        .ok()
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            let domain = std::env::var("ROOT_DOMAIN").unwrap_or_else(|_| "localhost".into());
            let domain = domain.trim_start_matches('.').to_string();
            let scheme = if domain.contains("localhost") {
                "http"
            } else {
                "https"
            };
            format!("{scheme}://{domain}")
        });
    format!("{base}/verify-email?token={token}")
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SignupBody {
    company_name: String,
    slug: String,
    email: String,
    #[serde(default)]
    admin_name: String,
    #[serde(default)]
    tos_accepted: bool,
}

async fn signup(State(state): State<AppState>, Json(b): Json<SignupBody>) -> Response {
    if !enabled() {
        return err(
            StatusCode::SERVICE_UNAVAILABLE,
            "Self-serve sign-up is closed. Request a demo instead.",
        );
    }
    let mailer = brevo::platform_mailer();
    if mailer.is_none() && production() {
        tracing::error!("self-serve sign-up attempted but BREVO_API_KEY is not configured");
        return err(
            StatusCode::SERVICE_UNAVAILABLE,
            "Sign-up is temporarily unavailable. Please try again later.",
        );
    }
    if !b.tos_accepted {
        return err(
            StatusCode::BAD_REQUEST,
            "Please accept the terms of service",
        );
    }
    let company = b.company_name.trim();
    if company.is_empty() || company.len() > 200 {
        return err(
            StatusCode::BAD_REQUEST,
            "Company name is required (max 200 characters)",
        );
    }
    let email = b.email.trim().to_lowercase();
    if !brevo::valid_email(&email) {
        return err(StatusCode::BAD_REQUEST, "Enter a valid work e-mail address");
    }
    let slug = b.slug.trim().to_lowercase();
    if let Some(p) = slug_problem(&slug) {
        return err(StatusCode::BAD_REQUEST, p);
    }
    let admin_name: String = b.admin_name.trim().chars().take(255).collect();

    let taken: bool = match sqlx::query_scalar(
        r#"SELECT EXISTS(SELECT 1 FROM tenants WHERE lower(slug) = $1)
               OR EXISTS(SELECT 1 FROM pending_signups WHERE lower(slug) = $1 AND consumed_at IS NULL
                         AND expires_at > NOW() AND lower(email) <> $2)"#,
    )
    .bind(&slug)
    .bind(&email)
    .fetch_one(&state.db)
    .await
    {
        Ok(v) => v,
        Err(e) => {
            tracing::error!(error = %e, "signup slug check failed");
            return err(StatusCode::INTERNAL_SERVER_ERROR, "Sign-up failed");
        }
    };
    if taken {
        return err(
            StatusCode::CONFLICT,
            "This workspace address is already taken. Choose another one.",
        );
    }
    let open: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM pending_signups WHERE lower(email) = $1 AND created_at > NOW() - INTERVAL '24 hours'",
    )
    .bind(&email)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    if open >= MAX_OPEN_PER_EMAIL {
        return err(StatusCode::TOO_MANY_REQUESTS, "Too many sign-up attempts for this address today. Check your inbox for an earlier link.");
    }

    let token = {
        use rand::RngCore;
        let mut b = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut b);
        hex::encode(b)
    };
    let id = format!("ps_{}", uuid::Uuid::new_v4().simple());
    if let Err(e) = sqlx::query(
        r#"INSERT INTO pending_signups (id, email, company_name, slug, admin_name, token_hash, tos_accepted_at, expires_at)
           VALUES ($1,$2,$3,$4,$5,$6,NOW(), NOW() + make_interval(hours => $7::int))"#,
    )
    .bind(&id)
    .bind(&email)
    .bind(company)
    .bind(&slug)
    .bind(&admin_name)
    .bind(hash_token(&token))
    .bind(TOKEN_TTL_HOURS as i32)
    .execute(&state.db)
    .await
    {
        tracing::error!(error = %e, "pending signup insert failed");
        return err(StatusCode::INTERNAL_SERVER_ERROR, "Sign-up failed");
    }

    let url = verify_url(&token);
    match mailer {
        Some(m) => {
            let e = |s: &str| {
                s.replace('&', "&amp;")
                    .replace('<', "&lt;")
                    .replace('>', "&gt;")
                    .replace('"', "&quot;")
            };
            let html = format!(
                "<div style=\"font-family:system-ui,sans-serif;font-size:14px;color:#1f2937\">\
                 <p>Confirm your e-mail to open the <strong>{}</strong> sandbox workspace.</p>\
                 <p><a href=\"{}\" style=\"display:inline-block;background:#2563eb;color:#fff;padding:10px 16px;text-decoration:none\">Open my workspace</a></p>\
                 <p style=\"color:#6b7280;font-size:12px\">The link expires in {} hours and works once. If you did not sign up, ignore this e-mail.</p></div>",
                e(company), e(&url), TOKEN_TTL_HOURS
            );
            let msg = brevo::message(&m, &email, "Confirm your Logistics CRM workspace", &html);
            if let Err(se) = brevo::send(&m, &msg).await {
                tracing::error!(detail = %se.detail(), "signup e-mail failed");
                let _ = sqlx::query("DELETE FROM pending_signups WHERE id = $1")
                    .bind(&id)
                    .execute(&state.db)
                    .await;
                return err(
                    StatusCode::BAD_GATEWAY,
                    "We could not send the verification e-mail. Please try again.",
                );
            }
            tracing::info!(slug = %slug, "self-serve signup started");
            (StatusCode::ACCEPTED, Json(json!({"ok": true}))).into_response()
        }
        // Development only (production refused above): hand back the link so the flow can be tested.
        None => (
            StatusCode::ACCEPTED,
            Json(json!({"ok": true, "devVerifyUrl": url})),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
struct VerifyBody {
    token: String,
}

async fn verify(State(state): State<AppState>, Json(b): Json<VerifyBody>) -> Response {
    let token = b.token.trim();
    if token.len() < 32 || token.len() > 128 {
        return err(
            StatusCode::BAD_REQUEST,
            "This verification link is not valid",
        );
    }
    // Consume exactly once.
    let row: Option<(String, String, String, String, String)> = match sqlx::query_as(
        r#"UPDATE pending_signups SET consumed_at = NOW()
           WHERE token_hash = $1 AND consumed_at IS NULL AND expires_at > NOW()
           RETURNING id, email, company_name, slug, admin_name"#,
    )
    .bind(hash_token(token))
    .fetch_optional(&state.db)
    .await
    {
        Ok(r) => r,
        Err(e) => {
            tracing::error!(error = %e, "signup verify failed");
            return err(StatusCode::INTERNAL_SERVER_ERROR, "Verification failed");
        }
    };
    let Some((id, email, company, slug, admin_name)) = row else {
        return err(
            StatusCode::GONE,
            "This link has expired or was already used. If you already opened your workspace, sign in; otherwise sign up again.",
        );
    };
    let provisioned = provision_tenant(
        &state.db,
        ProvisionInput {
            slug: &slug,
            name: &company,
            admin_email: &email,
            admin_name: &admin_name,
            admin_password: None,
            plan: None,
            mode: "sandbox",
            created_via: "self_serve",
            trial_days: Some(14),
        },
    )
    .await;
    match provisioned {
        Ok(p) => {
            tracing::info!(tenant_id = %p.tenant_id, slug = %p.slug, "self-serve workspace provisioned");
            Json(json!({
                "tenantId": p.tenant_id,
                "tenantSlug": p.slug,
                "loginUrl": tenant_login_url(&p.slug),
                "adminEmail": p.admin_email,
                "temporaryPassword": p.admin_password,
                "trialEndsAt": p.expires_at,
            }))
            .into_response()
        }
        Err(e) => {
            let msg = format!("{e:#}");
            tracing::error!(error = %msg, pending_id = %id, "self-serve provisioning failed");
            if msg.contains("already exists") {
                return err(StatusCode::CONFLICT, "This workspace address was taken in the meantime. Please sign up again with another address.");
            }
            // Let the user retry the same link.
            let _ = sqlx::query("UPDATE pending_signups SET consumed_at = NULL WHERE id = $1")
                .bind(&id)
                .execute(&state.db)
                .await;
            err(
                StatusCode::INTERNAL_SERVER_ERROR,
                "We could not open your workspace. Try the link again in a minute.",
            )
        }
    }
}

#[cfg(test)]
mod tests {
    use super::slug_problem;

    #[test]
    fn slugs() {
        assert!(slug_problem("acme-freight").is_none());
        assert!(slug_problem("www").is_some());
        assert!(slug_problem("api").is_some());
        assert!(slug_problem("-acme").is_some());
        assert!(slug_problem("acme_freight").is_some());
        assert!(slug_problem("xn--80ak6aa92e").is_some());
    }
}
