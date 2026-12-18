//! OpenAI Chat Completions provider with strict `json_schema` structured output.

use super::{
    classify_http, output_schema, parse_model_json, user_prompt, LlmError, LlmInput, LlmOutput,
    LlmProvider, SYSTEM_PROMPT,
};
use crate::config::Config;
use async_trait::async_trait;
use serde_json::{json, Value};
use std::time::{Duration, Instant};

pub struct OpenAiProvider {
    http: reqwest::Client,
    api_key: String,
    model: String,
    base_url: String,
}

impl OpenAiProvider {
    pub fn new(cfg: &Config) -> Self {
        Self {
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(cfg.llm_timeout_secs))
                .build()
                .expect("reqwest client"),
            api_key: cfg.openai_api_key.clone(),
            model: cfg.openai_model.clone(),
            base_url: cfg.openai_base_url.clone(),
        }
    }

    pub fn request_body(&self, input: &LlmInput) -> Value {
        json!({
            "model": self.model,
            "temperature": 0,
            "messages": [
                { "role": "system", "content": SYSTEM_PROMPT },
                { "role": "user", "content": user_prompt(input) }
            ],
            "response_format": {
                "type": "json_schema",
                "json_schema": { "name": "enquiry_analysis", "strict": true, "schema": output_schema() }
            }
        })
    }
}

#[async_trait]
impl LlmProvider for OpenAiProvider {
    fn name(&self) -> &'static str {
        "openai"
    }

    async fn analyze(&self, input: &LlmInput) -> Result<LlmOutput, LlmError> {
        if self.api_key.is_empty() {
            return Err(LlmError::Permanent(anyhow::anyhow!(
                "OPENAI_API_KEY not set"
            )));
        }
        let started = Instant::now();
        let res = self
            .http
            .post(format!("{}/chat/completions", self.base_url))
            .bearer_auth(&self.api_key)
            .json(&self.request_body(input))
            .send()
            .await
            .map_err(|e| LlmError::Transient(e.into()))?;
        let status = res.status().as_u16();
        let text = res
            .text()
            .await
            .map_err(|e| LlmError::Transient(e.into()))?;
        if !(200..300).contains(&status) {
            return Err(classify_http(status, &text, "openai"));
        }
        let v: Value = serde_json::from_str(&text).map_err(|e| LlmError::Transient(e.into()))?;
        let msg = v
            .pointer("/choices/0/message")
            .cloned()
            .unwrap_or(Value::Null);
        if let Some(refusal) = msg.get("refusal").and_then(|r| r.as_str()) {
            return Err(LlmError::Permanent(anyhow::anyhow!(
                "openai refused: {refusal}"
            )));
        }
        let content = msg.get("content").and_then(|c| c.as_str()).unwrap_or("");
        let parsed: Value = serde_json::from_str(content)
            .map_err(|e| LlmError::Transient(anyhow::anyhow!("openai content not JSON: {e}")))?;
        let mut out = parse_model_json(&parsed).map_err(LlmError::Transient)?;
        out.provider = "openai".into();
        out.model = v
            .get("model")
            .and_then(|m| m.as_str())
            .unwrap_or(&self.model)
            .to_string();
        out.input_tokens = v
            .pointer("/usage/prompt_tokens")
            .and_then(|n| n.as_i64())
            .map(|n| n as i32);
        out.output_tokens = v
            .pointer("/usage/completion_tokens")
            .and_then(|n| n.as_i64())
            .map(|n| n as i32);
        out.latency_ms = started.elapsed().as_millis() as i32;
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn request_uses_strict_schema() {
        let p = OpenAiProvider::new(&Config::for_tests("postgres://x", "http://crm"));
        let b = p.request_body(&LlmInput {
            channel: "email".into(),
            text: "hi".into(),
            client_name: None,
        });
        assert_eq!(b["response_format"]["json_schema"]["strict"], true);
        assert_eq!(b["messages"][0]["role"], "system");
    }
}
