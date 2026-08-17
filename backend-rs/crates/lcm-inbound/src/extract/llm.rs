//! Optional LLM JSON-mode extraction via configurable HTTP proxy.

use crate::schema::{InboundChannelMessage, ParsedEnquiryFields};
use anyhow::{bail, Context, Result};
use serde_json::{json, Value};

#[derive(Clone, Debug)]
pub struct LlmExtractConfig {
    pub enabled: bool,
    pub api_url: String,
    pub api_key: String,
    pub timeout_secs: u64,
}

impl LlmExtractConfig {
    pub fn from_env() -> Self {
        let api_url = std::env::var("INBOUND_LLM_API_URL")
            .or_else(|_| std::env::var("AI_DOC_EXTRACT_API_URL"))
            .unwrap_or_default();
        let enabled_flag = std::env::var("INBOUND_LLM_ENABLED")
            .or_else(|_| std::env::var("AI_DOC_EXTRACT_ENABLED"))
            .unwrap_or_else(|_| "false".into());
        let enabled = matches!(
            enabled_flag.to_lowercase().as_str(),
            "1" | "true" | "yes" | "on"
        ) && !api_url.trim().is_empty();
        Self {
            enabled,
            api_url,
            api_key: std::env::var("INBOUND_LLM_API_KEY")
                .or_else(|_| std::env::var("AI_DOC_EXTRACT_API_KEY"))
                .unwrap_or_default(),
            timeout_secs: std::env::var("INBOUND_LLM_TIMEOUT_SECS")
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(20),
        }
    }
}

const SYSTEM_PROMPT: &str = r#"Extract a logistics customer enquiry into JSON with keys:
customerName, requirementIntent, targetLocation, quantity, urgency, contactEmail, contactPhone, notes, confidence (0-1).
Return ONLY a JSON object. Use null for unknown fields. urgency should be low|normal|high when possible."#;

pub async fn extract_with_llm(msg: &InboundChannelMessage) -> Result<ParsedEnquiryFields> {
    let cfg = LlmExtractConfig::from_env();
    if !cfg.enabled {
        bail!("inbound LLM extraction disabled");
    }

    let user_content = format!(
        "channel={}\nsender={}\nsubject={}\n\n{}",
        msg.channel.as_str(),
        msg.sender_identifier,
        msg.subject.as_deref().unwrap_or(""),
        msg.body_text.chars().take(6000).collect::<String>()
    );

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(cfg.timeout_secs))
        .build()?;

    // OpenAI-compatible JSON mode payload; proxies may accept the same shape.
    let body = json!({
        "model": std::env::var("INBOUND_LLM_MODEL").unwrap_or_else(|_| "gpt-4o-mini".into()),
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": user_content}
        ],
        "temperature": 0.1
    });

    let mut req = client.post(&cfg.api_url).json(&body);
    if !cfg.api_key.is_empty() {
        req = req.bearer_auth(&cfg.api_key);
    }
    let resp = req.send().await.context("inbound LLM request")?;
    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        bail!(
            "LLM HTTP {}: {}",
            status,
            text.chars().take(200).collect::<String>()
        );
    }
    let v: Value = resp.json().await.context("inbound LLM json")?;
    let content = v
        .pointer("/choices/0/message/content")
        .and_then(|c| c.as_str())
        .map(|s| s.to_string())
        .or_else(|| {
            // Direct JSON object response from custom proxy.
            if v.get("customerName").is_some() || v.get("customer_name").is_some() {
                Some(v.to_string())
            } else {
                v.get("result").cloned().map(|r| r.to_string())
            }
        })
        .ok_or_else(|| anyhow::anyhow!("LLM response missing content"))?;

    let parsed: Value = serde_json::from_str(strip_code_fence(&content))
        .or_else(|_| serde_json::from_str(&content))
        .context("parse LLM JSON")?;

    Ok(map_llm_json(&parsed))
}

fn strip_code_fence(s: &str) -> &str {
    let t = s.trim();
    if let Some(rest) = t.strip_prefix("```json") {
        return rest.strip_suffix("```").unwrap_or(rest).trim();
    }
    if let Some(rest) = t.strip_prefix("```") {
        return rest.strip_suffix("```").unwrap_or(rest).trim();
    }
    t
}

fn map_llm_json(v: &Value) -> ParsedEnquiryFields {
    let get = |camel: &str, snake: &str| -> Option<String> {
        v.get(camel)
            .or_else(|| v.get(snake))
            .and_then(|x| {
                if x.is_null() {
                    None
                } else {
                    x.as_str()
                        .map(|s| s.to_string())
                        .or_else(|| Some(x.to_string()))
                }
            })
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty() && s != "null")
    };

    let confidence = v
        .get("confidence")
        .and_then(|c| c.as_f64())
        .unwrap_or(0.55)
        .clamp(0.0, 1.0);

    ParsedEnquiryFields {
        customer_name: get("customerName", "customer_name"),
        requirement_intent: get("requirementIntent", "requirement_intent"),
        target_location: get("targetLocation", "target_location"),
        quantity: get("quantity", "quantity"),
        urgency: get("urgency", "urgency"),
        contact_email: get("contactEmail", "contact_email"),
        contact_phone: get("contactPhone", "contact_phone"),
        extractor: "llm".into(),
        confidence,
        needs_human_review: confidence < 0.85,
        notes: get("notes", "notes"),
    }
}
