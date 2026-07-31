//! External HTTP integrations (WeasyPrint sidecar, carriers, etc.).

use anyhow::{Context, Result};
use serde_json::Value;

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
            http: reqwest::Client::new(),
        }
    }

    pub async fn health(&self) -> Result<()> {
        let url = format!("{}/health", self.base_url.trim_end_matches('/'));
        self.http.get(url).send().await?.error_for_status()?;
        Ok(())
    }

    pub async fn render_html(&self, html: &str) -> Result<Vec<u8>> {
        let url = format!("{}/pdf", self.base_url.trim_end_matches('/'));
        let resp = self
            .http
            .post(url)
            .json(&serde_json::json!({ "html": html }))
            .send()
            .await
            .context("weasyprint request")?
            .error_for_status()?;
        Ok(resp.bytes().await?.to_vec())
    }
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
