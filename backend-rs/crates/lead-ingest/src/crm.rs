//! Signed client for the CRM internal API (`docs/transformation/integration-contract-v1.md`).

use anyhow::{anyhow, Result};
use lcm_auth::service_auth;
use lcm_enquiry::automation::ExtractedEnquiry;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::Duration;

#[derive(Clone)]
pub struct CrmClient {
    base: String,
    secret: String,
    http: reqwest::Client,
}

/// Error classes drive retry policy: transient errors are retried with backoff, permanent ones
/// go straight to the dead-letter queue.
#[derive(Debug)]
pub enum CrmError {
    Transient(anyhow::Error),
    Permanent(anyhow::Error),
}

impl std::fmt::Display for CrmError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            CrmError::Transient(e) => write!(f, "transient CRM error: {e:#}"),
            CrmError::Permanent(e) => write!(f, "permanent CRM error: {e:#}"),
        }
    }
}

impl std::error::Error for CrmError {}

#[derive(Debug, Clone, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Identity {
    pub decision: String,
    pub tenant_id: Option<String>,
    pub branch_id: Option<String>,
    pub sales_user_id: Option<String>,
    pub sales_channel_id: Option<String>,
    pub client_id: Option<String>,
    pub client_name: Option<String>,
    pub contact_identifier_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftSubmission {
    pub tenant_id: String,
    pub sales_user_id: String,
    pub client_id: String,
    pub contact_identifier_id: Option<String>,
    pub channel: String,
    pub source_ref: String,
    pub conversation_key: Option<String>,
    pub classification: String,
    pub confidence: f64,
    pub field_confidence: Option<Value>,
    pub extracted: ExtractedEnquiry,
    pub duplicate_of_draft_id: Option<String>,
    pub sender_identifier: Option<String>,
    pub subject: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftResult {
    pub draft_id: String,
    pub status: String,
    pub created: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnquiryCandidate {
    pub id: String,
    pub reference: Option<String>,
    pub origin: Option<String>,
    pub destination: Option<String>,
    pub commodity: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentDraft {
    pub id: String,
    pub status: String,
    pub extracted: Option<Value>,
    pub conversation_key: Option<String>,
}

impl CrmClient {
    pub fn new(base: &str, secret: &str) -> Self {
        Self {
            base: base.trim_end_matches('/').to_string(),
            secret: secret.to_string(),
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(15))
                .build()
                .expect("reqwest client"),
        }
    }

    async fn send(
        &self,
        method: &str,
        path_and_query: &str,
        body: Option<&Value>,
    ) -> Result<(u16, Value), CrmError> {
        let bytes = body.map(|b| b.to_string().into_bytes()).unwrap_or_default();
        let ts = chrono::Utc::now().timestamp();
        let sig = service_auth::sign(&self.secret, ts, method, path_and_query, &bytes);
        let url = format!("{}{}", self.base, path_and_query);
        let req = match method {
            "GET" => self.http.get(&url),
            _ => self
                .http
                .post(&url)
                .header("content-type", "application/json")
                .body(bytes),
        }
        .header(service_auth::TIMESTAMP_HEADER, ts.to_string())
        .header(service_auth::SIGNATURE_HEADER, sig);
        let res = req.send().await.map_err(|e| {
            CrmError::Transient(anyhow!(e).context(format!("{method} {path_and_query}")))
        })?;
        let status = res.status().as_u16();
        let v: Value = res.json().await.unwrap_or(Value::Null);
        match status {
            200..=299 => Ok((status, v)),
            404 => Ok((status, v)),
            408 | 425 | 429 | 500..=599 => Err(CrmError::Transient(anyhow!(
                "CRM {method} {path_and_query} returned {status}: {v}"
            ))),
            _ => Err(CrmError::Permanent(anyhow!(
                "CRM {method} {path_and_query} returned {status}: {v}"
            ))),
        }
    }

    pub async fn resolve_identity(
        &self,
        channel: &str,
        recipient: &str,
        sender: &str,
    ) -> Result<Identity, CrmError> {
        let (_, v) = self
            .send(
                "POST",
                "/internal/v1/identity/resolve",
                Some(&json!({"channel": channel, "recipient": recipient, "sender": sender})),
            )
            .await?;
        serde_json::from_value(v).map_err(|e| CrmError::Permanent(e.into()))
    }

    pub async fn verify_inbound(
        &self,
        channel: &str,
        recipient: &str,
        text: &str,
    ) -> Result<bool, CrmError> {
        let (_, v) = self
            .send(
                "POST",
                "/internal/v1/channels/verify-inbound",
                Some(&json!({"channel": channel, "recipient": recipient, "text": text})),
            )
            .await?;
        Ok(v.get("verified").and_then(|b| b.as_bool()).unwrap_or(false))
    }

    pub async fn submit_draft(&self, d: &DraftSubmission) -> Result<DraftResult, CrmError> {
        let body = serde_json::to_value(d).map_err(|e| CrmError::Permanent(e.into()))?;
        let (_, v) = self
            .send("POST", "/internal/v1/enquiry-drafts", Some(&body))
            .await?;
        serde_json::from_value(v).map_err(|e| CrmError::Permanent(e.into()))
    }

    pub async fn submit_activity(&self, body: &Value) -> Result<bool, CrmError> {
        let (status, v) = self
            .send("POST", "/internal/v1/enquiry-activities", Some(body))
            .await?;
        if status == 404 {
            return Err(CrmError::Permanent(anyhow!("enquiry not found")));
        }
        Ok(v.get("recorded").and_then(|b| b.as_bool()).unwrap_or(false))
    }

    pub async fn enquiry_candidates(
        &self,
        tenant_id: &str,
        client_id: &str,
    ) -> Result<Vec<EnquiryCandidate>, CrmError> {
        let path = format!(
            "/internal/v1/enquiries/candidates?tenantId={}&clientId={}&limit=20",
            urlencoding::encode(tenant_id),
            urlencoding::encode(client_id)
        );
        let (_, v) = self.send("GET", &path, None).await?;
        serde_json::from_value(v.get("items").cloned().unwrap_or(json!([])))
            .map_err(|e| CrmError::Permanent(e.into()))
    }

    pub async fn recent_drafts(
        &self,
        tenant_id: &str,
        client_id: &str,
        hours: i32,
    ) -> Result<Vec<RecentDraft>, CrmError> {
        let path = format!(
            "/internal/v1/enquiry-drafts/recent?tenantId={}&clientId={}&hours={hours}",
            urlencoding::encode(tenant_id),
            urlencoding::encode(client_id)
        );
        let (_, v) = self.send("GET", &path, None).await?;
        serde_json::from_value(v.get("items").cloned().unwrap_or(json!([])))
            .map_err(|e| CrmError::Permanent(e.into()))
    }
}
