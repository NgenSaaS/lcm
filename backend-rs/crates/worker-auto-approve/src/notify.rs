//! Outbox e-mail delivery loop (Brevo transactional API). Runs beside the auto-approval loop.

use async_trait::async_trait;
use lcm_db::begin_tenant_tx;
use lcm_enquiry::notify::{dispatch_tenant, tenants_with_pending_email, Mailer, SendError};
use serde_json::json;
use sqlx::PgPool;
use std::time::Duration;
use tokio::sync::watch;

pub struct BrevoMailer {
    http: reqwest::Client,
    api_key: String,
    base_url: String,
    sender_email: String,
    sender_name: String,
}

impl BrevoMailer {
    /// `None` when BREVO_API_KEY is not configured (rows then stay pending; nothing is lost).
    pub fn from_env() -> Option<Self> {
        let api_key = std::env::var("BREVO_API_KEY")
            .ok()
            .filter(|k| !k.trim().is_empty())?;
        Some(Self {
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(15))
                .build()
                .ok()?,
            api_key,
            base_url: std::env::var("BREVO_API_BASE_URL")
                .unwrap_or_else(|_| "https://api.brevo.com".into()),
            sender_email: std::env::var("BREVO_SENDER_EMAIL")
                .unwrap_or_else(|_| "noreply@logisticscrm.app".into()),
            sender_name: std::env::var("BREVO_SENDER_NAME")
                .unwrap_or_else(|_| "Logistics CRM".into()),
        })
    }
}

#[async_trait]
impl Mailer for BrevoMailer {
    async fn send(&self, to: &str, subject: &str, html: &str) -> Result<(), SendError> {
        let body = json!({
            "sender": {"name": self.sender_name, "email": self.sender_email},
            "to": [{"email": to}],
            "subject": subject,
            "htmlContent": html,
        });
        let res = self
            .http
            .post(format!(
                "{}/v3/smtp/email",
                self.base_url.trim_end_matches('/')
            ))
            .header("api-key", &self.api_key)
            .json(&body)
            .send()
            .await
            .map_err(|e| SendError::Transient(e.to_string()))?;
        let st = res.status();
        if st.is_success() {
            return Ok(());
        }
        let text: String = res
            .text()
            .await
            .unwrap_or_default()
            .chars()
            .take(300)
            .collect();
        let msg = format!("brevo {st}: {text}");
        if st.as_u16() == 429 || st.is_server_error() || st.as_u16() == 408 {
            Err(SendError::Transient(msg))
        } else {
            Err(SendError::Permanent(msg))
        }
    }
}

pub async fn run(pool: PgPool, mut stop: watch::Receiver<bool>) {
    let Some(mailer) = BrevoMailer::from_env() else {
        tracing::warn!(
            "BREVO_API_KEY not set: notification e-mails stay queued in notification_outbox"
        );
        return;
    };
    let interval = Duration::from_secs(
        std::env::var("NOTIFY_INTERVAL_SECS")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(30u64)
            .max(5),
    );
    let max_attempts: i32 = std::env::var("NOTIFY_MAX_ATTEMPTS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(5);
    let app_url = std::env::var("APP_PUBLIC_URL")
        .ok()
        .filter(|s| !s.is_empty());
    tracing::info!(
        interval_secs = interval.as_secs(),
        "notification dispatcher started"
    );
    loop {
        if *stop.borrow() {
            break;
        }
        match tenants_with_pending_email(&pool, max_attempts).await {
            Ok(tenants) => {
                for tenant in tenants {
                    let res = async {
                        let mut tx = begin_tenant_tx(&pool, &tenant).await?;
                        let r =
                            dispatch_tenant(&mut tx, &mailer, 20, max_attempts, app_url.as_deref())
                                .await?;
                        tx.commit().await?;
                        anyhow::Ok(r)
                    }
                    .await;
                    match res {
                        Ok(r) if r.sent + r.retrying + r.failed > 0 => {
                            tracing::info!(tenant_id = %tenant, sent = r.sent, retrying = r.retrying, failed = r.failed, "notifications dispatched")
                        }
                        Ok(_) => {}
                        Err(e) => {
                            tracing::error!(tenant_id = %tenant, error = %format!("{e:#}"), "notification dispatch failed")
                        }
                    }
                }
            }
            Err(e) => tracing::error!(error = %format!("{e:#}"), "notification discovery failed"),
        }
        tokio::select! {
            _ = tokio::time::sleep(interval) => {}
            _ = stop.changed() => {}
        }
    }
}
