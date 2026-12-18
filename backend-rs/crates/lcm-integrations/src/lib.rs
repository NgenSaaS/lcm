//! External HTTP integrations (WeasyPrint, Razorpay, carriers, accounting).

pub mod accounting;

pub use accounting::{
    adapter_for_provider, AccountingAdapter, FakeAccountingAdapter, SyncResult,
    XeroAccountingAdapter,
};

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
            bail!(
                "Razorpay error: {}",
                text.chars().take(300).collect::<String>()
            );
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

/// FedEx Track — client_credentials OAuth then trackingnumbers API.
pub struct FedExClient {
    client_id: String,
    client_secret: String,
    http: reqwest::Client,
}

impl FedExClient {
    pub fn from_env() -> Option<Self> {
        let client_id = std::env::var("FEDEX_CLIENT_ID").unwrap_or_default();
        let client_secret = std::env::var("FEDEX_CLIENT_SECRET").unwrap_or_default();
        if client_id.trim().is_empty() || client_secret.trim().is_empty() {
            return None;
        }
        if std::env::var("FEDEX_ENABLED").unwrap_or_else(|_| "true".into()) == "false" {
            return None;
        }
        Some(Self {
            client_id,
            client_secret,
            http: reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(25))
                .build()
                .unwrap_or_else(|_| reqwest::Client::new()),
        })
    }

    pub async fn track(&self, tracking_number: &str) -> Result<Value> {
        let tok = self
            .http
            .post("https://apis.fedex.com/oauth/token")
            .form(&[
                ("grant_type", "client_credentials"),
                ("client_id", self.client_id.as_str()),
                ("client_secret", self.client_secret.as_str()),
            ])
            .send()
            .await
            .context("fedex oauth")?;
        if !tok.status().is_success() {
            let text = tok.text().await.unwrap_or_default();
            bail!(
                "FedEx oauth failed: {}",
                text.chars().take(200).collect::<String>()
            );
        }
        let access = tok
            .json::<Value>()
            .await?
            .get("access_token")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let tr = self
            .http
            .post("https://apis.fedex.com/track/v1/trackingnumbers")
            .bearer_auth(&access)
            .json(&serde_json::json!({
                "includeDetailedScans": true,
                "trackingInfo": [{ "trackingNumberInfo": { "trackingNumber": tracking_number } }]
            }))
            .send()
            .await
            .context("fedex track")?;
        let status_ok = tr.status().is_success();
        let data: Value = tr.json().await.unwrap_or(Value::Null);
        let detail = data
            .pointer("/output/completeTrackResults/0/trackResults/0/latestStatusDetail/description")
            .and_then(|v| v.as_str())
            .unwrap_or("In transit");
        Ok(serde_json::json!({
            "provider": "fedex",
            "carrier": "fedex",
            "trackingNumber": tracking_number,
            "status": if status_ok { "ok" } else { "error" },
            "statusDetail": detail,
            "mappedStatusCode": "in_transit",
            "raw": data,
            "events": []
        }))
    }
}

pub struct DhlClient {
    api_key: String,
    http: reqwest::Client,
}

impl DhlClient {
    pub fn from_env() -> Option<Self> {
        let api_key = std::env::var("DHL_API_KEY").unwrap_or_default();
        if api_key.trim().is_empty() {
            return None;
        }
        Some(Self {
            api_key,
            http: reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(25))
                .build()
                .unwrap_or_else(|_| reqwest::Client::new()),
        })
    }

    pub async fn track(&self, tracking_number: &str) -> Result<Value> {
        let url = format!(
            "https://api-eu.dhl.com/track/shipments?trackingNumber={}",
            urlencoding::encode(tracking_number)
        );
        let resp = self
            .http
            .get(url)
            .header("DHL-API-Key", &self.api_key)
            .send()
            .await
            .context("dhl track")?;
        let status_ok = resp.status().is_success();
        let data: Value = resp.json().await.unwrap_or(Value::Null);
        let detail = data
            .pointer("/shipments/0/status/description")
            .and_then(|v| v.as_str())
            .unwrap_or("In transit");
        Ok(serde_json::json!({
            "provider": "dhl",
            "carrier": "dhl",
            "trackingNumber": tracking_number,
            "status": if status_ok { "ok" } else { "error" },
            "statusDetail": detail,
            "mappedStatusCode": "in_transit",
            "raw": data,
            "events": []
        }))
    }
}

pub fn carrier_env_configured(code: &str) -> bool {
    match code {
        "fedex" => FedExClient::from_env().is_some(),
        "dhl" => DhlClient::from_env().is_some(),
        "searates" => !std::env::var("SEARATES_API_KEY")
            .unwrap_or_default()
            .trim()
            .is_empty(),
        "vizion" => !std::env::var("VIZION_API_KEY")
            .unwrap_or_default()
            .trim()
            .is_empty(),
        "cargoai" => {
            !std::env::var("CARGOAI_API_KEY")
                .unwrap_or_default()
                .trim()
                .is_empty()
                || (!std::env::var("CARGOAI_CLIENT_ID")
                    .unwrap_or_default()
                    .trim()
                    .is_empty()
                    && !std::env::var("CARGOAI_CLIENT_SECRET")
                        .unwrap_or_default()
                        .trim()
                        .is_empty())
        }
        _ => false,
    }
}
