//! HTTP clients: the NgenSaaS workspace (agent API) and TallyPrime's XML port on this PC.

use anyhow::{anyhow, bail, Result};
use lcm_tally::{ImportReply, TallyLedger};
use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

/// `https://alpha.ngensaas.shop/` → `https://alpha.ngensaas.shop`; adds `https://` when missing.
pub fn normalize_workspace(addr: &str) -> Result<String> {
    let a = addr.trim().trim_end_matches('/');
    if a.is_empty() {
        bail!("Enter your workspace address");
    }
    let a = if a.contains("://") {
        a.to_string()
    } else {
        format!("https://{a}")
    };
    let local = a.starts_with("http://127.0.0.1") || a.starts_with("http://localhost");
    if !a.starts_with("https://") && !local {
        bail!("The workspace address must start with https://");
    }
    if a.chars().any(char::is_whitespace) {
        bail!("The workspace address must not contain spaces");
    }
    Ok(a)
}

fn http(timeout: Duration) -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(timeout)
        .user_agent(format!("NgenSaaS-Tally-Agent/{VERSION}"))
        .build()
        .expect("http client")
}

/// The CRM refused the device credential: this PC must be paired again.
#[derive(Debug)]
pub struct NotPaired;
impl std::fmt::Display for NotPaired {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("This PC is no longer paired with the workspace")
    }
}
impl std::error::Error for NotPaired {}

pub struct Crm {
    base: String,
    token: Option<String>,
    http: reqwest::Client,
    /// Development only: name the workspace when talking to a local API.
    slug: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Paired {
    pub agent_id: String,
    pub token: String,
    #[serde(default)]
    pub workspace_name: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub job_id: String,
    pub invoice_number: String,
    pub company_name: String,
    pub xml: String,
}

impl Crm {
    pub fn new(base: &str, token: Option<String>) -> Self {
        Self {
            base: base.trim_end_matches('/').to_string(),
            token,
            http: http(Duration::from_secs(40)),
            slug: std::env::var("TALLY_AGENT_DEV_SLUG")
                .ok()
                .filter(|s| !s.is_empty()),
        }
    }

    fn req(&self, method: reqwest::Method, path: &str) -> reqwest::RequestBuilder {
        let mut r = self.http.request(method, format!("{}{}", self.base, path));
        if let Some(t) = &self.token {
            r = r.bearer_auth(t);
        }
        if let Some(s) = &self.slug {
            r = r.header("x-tenant-slug", s);
        }
        r
    }

    async fn send(&self, r: reqwest::RequestBuilder) -> Result<Value> {
        let res = r
            .send()
            .await
            .map_err(|e| anyhow!("Cannot reach the workspace: {e}"))?;
        let status = res.status();
        let body: Value = res.json().await.unwrap_or(Value::Null);
        if status == reqwest::StatusCode::UNAUTHORIZED && self.token.is_some() {
            return Err(NotPaired.into());
        }
        if !status.is_success() {
            let detail = body
                .get("detail")
                .and_then(Value::as_str)
                .unwrap_or("The workspace refused the request");
            bail!("{detail}");
        }
        Ok(body)
    }

    pub async fn pair(&self, code: &str, machine: &str) -> Result<Paired> {
        let body = self
            .send(
                self.req(reqwest::Method::POST, "/api/agent/v1/pair")
                    .json(&json!({
                        "code": code, "machineName": machine, "agentVersion": VERSION,
                    })),
            )
            .await?;
        Ok(serde_json::from_value(body)?)
    }

    pub async fn unpair(&self) -> Result<()> {
        self.send(
            self.req(reqwest::Method::POST, "/api/agent/v1/unpair")
                .json(&json!({})),
        )
        .await
        .map(|_| ())
    }

    pub async fn heartbeat(
        &self,
        machine: &str,
        reachable: bool,
        companies: &[String],
        error: Option<&str>,
    ) -> Result<Value> {
        self.send(
            self.req(reqwest::Method::POST, "/api/agent/v1/heartbeat")
                .json(&json!({
                    "agentVersion": VERSION, "machineName": machine, "tallyReachable": reachable,
                    "companies": companies, "error": error,
                })),
        )
        .await
    }

    pub async fn put_ledgers(&self, company: &str, ledgers: &[TallyLedger]) -> Result<()> {
        self.send(
            self.req(reqwest::Method::PUT, "/api/agent/v1/tally-ledgers")
                .json(&json!({
                    "companyName": company, "ledgers": ledgers,
                })),
        )
        .await
        .map(|_| ())
    }

    /// Long poll for up to 25 seconds.
    pub async fn jobs(&self) -> Result<(Vec<Job>, bool)> {
        let v = self
            .send(self.req(reqwest::Method::GET, "/api/agent/v1/jobs?wait=25"))
            .await?;
        let paused = v.get("paused").and_then(Value::as_bool).unwrap_or(false);
        let jobs = serde_json::from_value(v.get("jobs").cloned().unwrap_or(json!([])))?;
        Ok((jobs, paused))
    }

    pub async fn posted(&self, job_id: &str, reply: &ImportReply) -> Result<()> {
        self.send(
            self.req(
                reqwest::Method::POST,
                &format!("/api/agent/v1/jobs/{job_id}/result"),
            )
            .json(&json!({ "outcome": "posted", "reply": reply })),
        )
        .await
        .map(|_| ())
    }

    pub async fn unreachable(&self, job_id: &str, message: &str) -> Result<()> {
        self.send(
            self.req(
                reqwest::Method::POST,
                &format!("/api/agent/v1/jobs/{job_id}/result"),
            )
            .json(&json!({ "outcome": "unreachable", "message": message })),
        )
        .await
        .map(|_| ())
    }
}

/// TallyPrime's built-in XML server (F1 Help → Settings → Connectivity).
pub struct Tally {
    url: String,
    http: reqwest::Client,
}

impl Tally {
    pub fn new(url: &str) -> Self {
        Self {
            url: url.trim().trim_end_matches('/').to_string(),
            http: http(Duration::from_secs(60)),
        }
    }

    pub async fn post(&self, xml: &str) -> Result<String> {
        let res = self
            .http
            .post(&self.url)
            .header("Content-Type", "text/xml; charset=utf-8")
            .body(xml.to_string())
            .send()
            .await
            .map_err(|_| {
                anyhow!(
                    "TallyPrime is not answering at {}. Open TallyPrime and the company.",
                    self.url
                )
            })?;
        let bytes = res.bytes().await?;
        Ok(decode(&bytes))
    }

    pub async fn companies(&self) -> Result<Vec<String>> {
        Ok(lcm_tally::parse_companies(
            &self.post(&lcm_tally::list_companies_request()).await?,
        ))
    }

    pub async fn ledgers(&self, company: &str) -> Result<Vec<TallyLedger>> {
        Ok(lcm_tally::parse_ledgers(
            &self.post(&lcm_tally::list_ledgers_request(company)).await?,
        ))
    }
}

/// Tally answers in UTF-8 or UTF-16 depending on version and settings.
pub fn decode(bytes: &[u8]) -> String {
    if bytes.len() >= 2 && bytes[0] == 0xFF && bytes[1] == 0xFE {
        let units: Vec<u16> = bytes[2..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| u16::from_le_bytes(*c))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    if bytes.len() >= 2 && bytes[1] == 0 && bytes[0] == b'<' {
        let units: Vec<u16> = bytes
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| u16::from_le_bytes(*c))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    String::from_utf8_lossy(bytes)
        .trim_start_matches('\u{feff}')
        .to_string()
}

pub fn machine_name() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "Tally PC".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn workspace_addresses() {
        assert_eq!(
            normalize_workspace("alpha.ngensaas.shop/").unwrap(),
            "https://alpha.ngensaas.shop"
        );
        assert!(normalize_workspace("http://alpha.ngensaas.shop").is_err());
        assert!(normalize_workspace("http://127.0.0.1:8080").is_ok());
        assert!(normalize_workspace(" ").is_err());
    }

    #[test]
    fn decodes_utf16_replies() {
        let s = "<RESPONSE>ok</RESPONSE>";
        let mut b = vec![0xFF, 0xFE];
        for u in s.encode_utf16() {
            b.extend_from_slice(&u.to_le_bytes());
        }
        assert_eq!(decode(&b), s);
        assert_eq!(decode(s.as_bytes()), s);
    }
}
