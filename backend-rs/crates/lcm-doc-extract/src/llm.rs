//! OpenAI-compatible JSON-mode (text or vision) extraction.

use crate::config::ExtractConfig;
use anyhow::{bail, Context, Result};
use async_trait::async_trait;
use base64::Engine;
use serde_json::{json, Value};
use std::sync::Arc;

pub const SYSTEM_PROMPT: &str = r#"You extract logistics paperwork (invoice, quote, packing list, or bill of lading) into a JSON object for a CRM enquiry form.
Return ONLY a JSON object with:
- documentType: invoice_sheet | quote_variant | bill_of_lading | packing_list | other
- fields: enquiry-shaped object using these camelCase keys when present:
  customerCompanyName, contactPerson, contactEmail, contactPhone, gstTaxId, customerType (shipper|consignee|notify|forwarder),
  originCountry (ISO-2), originState, originCity, originPortCode, pickupAddress,
  destCountry (ISO-2), destState, destCity, destPortCode, deliveryAddress,
  commodityDescription, hsCode, packagingType, numPackages, grossWeightKg, volumeCbm, dimensionsDescription,
  cargoLines: [{description, packagingType, quantity, grossWeightKg, volumeCbm, dimensionsCm}],
  lineItems: [{description, quantity}],
  shipmentType: import|export|domestic|cross_trade,
  serviceType: sea|air|road|multimodal,
  modeType, incoterms, seaContainerType, seaContainerCount, seaShippingLinePreference,
  airPreferredAirline, airAwbType,
  readyDate, expectedDeliveryDate, pickupDate (YYYY-MM-DD),
  paymentTerms, currency (ISO-3), targetBudget (number),
  attachHasInvoice (boolean), attachHasPackingList (boolean),
  internalNotes (string; prefix identifiers as "BL: …", "AWB: …", "CNTR: …" when those numbers appear),
  enquiryRemarks, source
- confidence: object mapping the same field names to a number 0-1
Use null for unknown fields. Do not invent clientId. Prefer ISO country codes and sea|air|road serviceType."#;

#[async_trait]
pub trait LlmClient: Send + Sync {
    async fn extract_from_text(&self, filename: &str, text: &str) -> Result<Value>;
    async fn extract_from_images(
        &self,
        filename: &str,
        images: &[(String, Vec<u8>)],
    ) -> Result<Value>;
}

/// Production HTTP client (OpenAI-compatible JSON mode).
#[derive(Clone, Debug)]
pub struct HttpLlm {
    cfg: ExtractConfig,
}

impl HttpLlm {
    pub fn new(cfg: ExtractConfig) -> Self {
        Self { cfg }
    }
}

#[async_trait]
impl LlmClient for HttpLlm {
    async fn extract_from_text(&self, filename: &str, text: &str) -> Result<Value> {
        let clipped: String = text.chars().take(24_000).collect();
        let user = format!("filename={filename}\n\n{clipped}");
        call_llm(
            &self.cfg,
            json!([
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": user}
            ]),
        )
        .await
    }

    async fn extract_from_images(
        &self,
        filename: &str,
        images: &[(String, Vec<u8>)],
    ) -> Result<Value> {
        let mut content = vec![json!({
            "type": "text",
            "text": format!("filename={filename}. Extract enquiry fields from these page images.")
        })];
        for (mime, bytes) in images {
            let b64 = Engine::encode(&base64::engine::general_purpose::STANDARD, bytes);
            content.push(json!({
                "type": "image_url",
                "image_url": { "url": format!("data:{mime};base64,{b64}") }
            }));
        }
        call_llm(
            &self.cfg,
            json!([
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": content}
            ]),
        )
        .await
    }
}

/// In-process stub used by unit/integration tests. Never calls a paid model.
#[derive(Clone, Debug)]
pub struct FakeLlm {
    pub payload: Value,
    pub error: Option<String>,
}

impl FakeLlm {
    pub fn fixture() -> Self {
        Self {
            payload: default_fixture_json(),
            error: None,
        }
    }

    pub fn fail(message: impl Into<String>) -> Self {
        Self {
            payload: json!({}),
            error: Some(message.into()),
        }
    }

    pub fn from_env() -> Self {
        if matches!(
            std::env::var("DOC_EXTRACT_FAKE_LLM_ERROR")
                .unwrap_or_default()
                .to_lowercase()
                .as_str(),
            "1" | "true" | "yes"
        ) {
            return Self::fail("fake LLM error");
        }
        if let Ok(raw) = std::env::var("DOC_EXTRACT_FAKE_LLM_JSON") {
            if let Ok(payload) = serde_json::from_str(&raw) {
                return Self {
                    payload,
                    error: None,
                };
            }
        }
        Self::fixture()
    }
}

#[async_trait]
impl LlmClient for FakeLlm {
    async fn extract_from_text(&self, _filename: &str, _text: &str) -> Result<Value> {
        if let Some(err) = &self.error {
            bail!("{err}");
        }
        Ok(self.payload.clone())
    }

    async fn extract_from_images(
        &self,
        _filename: &str,
        _images: &[(String, Vec<u8>)],
    ) -> Result<Value> {
        if let Some(err) = &self.error {
            bail!("{err}");
        }
        Ok(self.payload.clone())
    }
}

pub fn default_fixture_json() -> Value {
    json!({
        "documentType": "invoice_sheet",
        "fields": {
            "customerCompanyName": "Acme Freight",
            "originCountry": "IN",
            "hsCode": "8708.99",
            "commodityDescription": "Auto parts",
            "internalNotes": "BL: ABC1234567"
        },
        "confidence": {
            "customerCompanyName": 0.95,
            "hsCode": 0.4,
            "commodityDescription": 0.91
        }
    })
}

/// Prefer an in-process fake when `DOC_EXTRACT_FAKE_LLM` is set (CI / Axum tests).
pub fn llm_client_from_config(cfg: &ExtractConfig) -> Arc<dyn LlmClient> {
    let fake = std::env::var("DOC_EXTRACT_FAKE_LLM").unwrap_or_default();
    if matches!(fake.to_lowercase().as_str(), "1" | "true" | "yes" | "on") {
        Arc::new(FakeLlm::from_env())
    } else {
        Arc::new(HttpLlm::new(cfg.clone()))
    }
}

async fn call_llm(cfg: &ExtractConfig, messages: Value) -> Result<Value> {
    if !cfg.llm_enabled {
        bail!("document LLM extraction disabled");
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(cfg.timeout_secs.max(1)))
        .build()?;
    let body = json!({
        "model": cfg.model,
        "response_format": {"type": "json_object"},
        "messages": messages,
        "temperature": 0.1
    });
    let mut req = client.post(&cfg.api_url).json(&body);
    if !cfg.api_key.is_empty() {
        req = req.bearer_auth(&cfg.api_key);
    }
    let resp = req.send().await.context("doc-extract LLM request")?;
    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        bail!(
            "LLM HTTP {}: {}",
            status,
            text.chars().take(240).collect::<String>()
        );
    }
    let v: Value = resp.json().await.context("doc-extract LLM json")?;
    let content = v
        .pointer("/choices/0/message/content")
        .and_then(|c| c.as_str())
        .map(|s| s.to_string())
        .or_else(|| {
            if v.get("fields").is_some() || v.get("documentType").is_some() {
                Some(v.to_string())
            } else {
                None
            }
        })
        .ok_or_else(|| anyhow::anyhow!("LLM response missing content"))?;
    parse_llm_json_content(&content)
}

pub fn parse_llm_json_content(content: &str) -> Result<Value> {
    let stripped = strip_code_fence(content);
    serde_json::from_str(stripped)
        .or_else(|_| serde_json::from_str(content.trim()))
        .context("parse LLM JSON")
}

pub fn strip_code_fence(s: &str) -> &str {
    let t = s.trim();
    if let Some(rest) = t.strip_prefix("```json") {
        return rest.strip_suffix("```").unwrap_or(rest).trim();
    }
    if let Some(rest) = t.strip_prefix("```") {
        return rest.strip_suffix("```").unwrap_or(rest).trim();
    }
    t
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_fields_and_confidence() {
        let v = parse_llm_json_content(
            r#"{"documentType":"invoice_sheet","fields":{"hsCode":"1"},"confidence":{"hsCode":0.9}}"#,
        )
        .unwrap();
        assert_eq!(v["fields"]["hsCode"], "1");
        assert_eq!(v["confidence"]["hsCode"], 0.9);
    }

    #[test]
    fn strips_json_code_fence() {
        let v = parse_llm_json_content("```json\n{\"fields\":{\"a\":1}}\n```").unwrap();
        assert_eq!(v["fields"]["a"], 1);
    }

    #[test]
    fn missing_fields_is_still_json() {
        let v = parse_llm_json_content(r#"{"documentType":"other"}"#).unwrap();
        assert!(v.get("fields").is_none());
        assert_eq!(v["documentType"], "other");
    }

    #[test]
    fn rejects_non_json() {
        assert!(parse_llm_json_content("not-json").is_err());
    }
}
