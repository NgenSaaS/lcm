//! External HTTP integrations (WeasyPrint, Razorpay, etc.).

use anyhow::{bail, Context, Result};
use hmac::{Hmac, Mac};
use serde::Deserialize;
use serde_json::Value;
use sha2::Sha256;

type HmacSha256 = Hmac<Sha256>;

#[derive(Clone)]
pub struct WeasyPrintClient {
    base_url: String,
    http: reqwest::Client,
}

impl WeasyPrintClient {
    pub fn from_env() -> Self {
        Self {
            base_url: std::env::var("WEASYPRINT_SERVICE_URL")
                .unwrap_or_else(|_| "http://127.0.0.1:8080".into()),
            http: reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(120))
                .build()
                .unwrap_or_else(|_| reqwest::Client::new()),
        }
    }

    pub async fn health(&self) -> Result<()> {
        let url = format!("{}/health", self.base_url.trim_end_matches('/'));
        self.http.get(url).send().await?.error_for_status()?;
        Ok(())
    }

    /// POST `/render` with `{html, base_url}` → raw PDF bytes (sidecar contract).
    pub async fn render_html(&self, html: &str, base_url: &str) -> Result<Vec<u8>> {
        let url = format!("{}/render", self.base_url.trim_end_matches('/'));
        let resp = self
            .http
            .post(url)
            .json(&serde_json::json!({ "html": html, "base_url": base_url }))
            .send()
            .await
            .context("weasyprint request")?
            .error_for_status()
            .context("weasyprint status")?;
        Ok(resp.bytes().await?.to_vec())
    }
}

#[derive(Clone)]
pub struct RazorpayClient {
    key_id: String,
    key_secret: String,
    webhook_secret: String,
    http: reqwest::Client,
}

#[derive(Debug, Deserialize)]
pub struct RazorpayPaymentLink {
    pub id: String,
    pub short_url: Option<String>,
    pub url: Option<String>,
    pub status: Option<String>,
}

impl RazorpayClient {
    pub fn from_env() -> Result<Self> {
        let key_id = std::env::var("RAZORPAY_KEY_ID").unwrap_or_default();
        let key_secret = std::env::var("RAZORPAY_KEY_SECRET").unwrap_or_default();
        if key_id.trim().is_empty() || key_secret.trim().is_empty() {
            bail!("Razorpay is not configured (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET)");
        }
        Ok(Self {
            key_id,
            key_secret,
            webhook_secret: std::env::var("RAZORPAY_WEBHOOK_SECRET").unwrap_or_default(),
            http: reqwest::Client::new(),
        })
    }

    pub fn configured() -> bool {
        let id = std::env::var("RAZORPAY_KEY_ID").unwrap_or_default();
        let secret = std::env::var("RAZORPAY_KEY_SECRET").unwrap_or_default();
        !id.trim().is_empty() && !secret.trim().is_empty()
    }

    pub async fn create_payment_link(
        &self,
        amount_minor: i64,
        currency: &str,
        description: &str,
        reference_id: &str,
        notes: Value,
    ) -> Result<RazorpayPaymentLink> {
        let payload = serde_json::json!({
            "amount": amount_minor,
            "currency": currency,
            "accept_partial": false,
            "description": description,
            "reference_id": reference_id,
            "notes": notes,
        });
        let resp = self
            .http
            .post("https://api.razorpay.com/v1/payment_links")
            .basic_auth(&self.key_id, Some(&self.key_secret))
            .json(&payload)
            .send()
            .await
            .context("razorpay request")?;
        if !resp.status().is_success() {
            let text = resp.text().await.unwrap_or_default();
            bail!("Razorpay error: {}", text.chars().take(300).collect::<String>());
        }
        Ok(resp.json().await?)
    }

    pub fn verify_webhook(&self, body: &[u8], signature: &str) -> bool {
        if self.webhook_secret.is_empty() || signature.is_empty() {
            return false;
        }
        let Ok(mut mac) = HmacSha256::new_from_slice(self.webhook_secret.as_bytes()) else {
            return false;
        };
        mac.update(body);
        let expected = hex::encode(mac.finalize().into_bytes());
        constant_time_eq(expected.as_bytes(), signature.as_bytes())
    }
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut d = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        d |= x ^ y;
    }
    d == 0
}

pub async fn ping_json(url: &str) -> Result<Value> {
    let v = reqwest::Client::new()
        .get(url)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    Ok(v)
}
