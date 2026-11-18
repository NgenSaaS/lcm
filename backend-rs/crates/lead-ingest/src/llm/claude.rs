//! Anthropic Messages API provider. Structured output is enforced by forcing a single tool whose
//! `input_schema` is the shared output schema.

use super::{
    classify_http, output_schema, parse_model_json, user_prompt, LlmError, LlmInput, LlmOutput,
    LlmProvider, SYSTEM_PROMPT,
};
use crate::config::Config;
use async_trait::async_trait;
use serde_json::{json, Value};
use std::time::{Duration, Instant};

const TOOL: &str = "record_enquiry_analysis";

pub struct ClaudeProvider {
    http: reqwest::Client,
    api_key: String,
    model: String,
    base_url: String,
}

impl ClaudeProvider {
    pub fn new(cfg: &Config) -> Self {
        Self {
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(cfg.llm_timeout_secs))
                .build()
                .expect("reqwest client"),
            api_key: cfg.anthropic_api_key.clone(),
            model: cfg.anthropic_model.clone(),
            base_url: std::env::var("ANTHROPIC_BASE_URL")
                .unwrap_or_else(|_| "https://api.anthropic.com".into())
                .trim_end_matches('/')
                .to_string(),
        }
    }

    pub fn request_body(&self, input: &LlmInput) -> Value {
        json!({
            "model": self.model,
            "max_tokens": 2048,
            "temperature": 0,
            "system": SYSTEM_PROMPT,
            "messages": [{ "role": "user", "content": user_prompt(input) }],
            "tools": [{
                "name": TOOL,
                "description": "Record the classification and extracted freight details of the message.",
                "input_schema": output_schema()
            }],
            "tool_choice": { "type": "tool", "name": TOOL }
        })
    }
}

/// Pull the forced tool call's input out of a Messages API response.
pub fn tool_input(resp: &Value) -> Option<&Value> {
    resp.get("content")?
        .as_array()?
        .iter()
        .find(|b| b.get("type").and_then(|t| t.as_str()) == Some("tool_use"))
        .and_then(|b| b.get("input"))
}

#[async_trait]
impl LlmProvider for ClaudeProvider {
    fn name(&self) -> &'static str {
        "claude"
    }

    async fn analyze(&self, input: &LlmInput) -> Result<LlmOutput, LlmError> {
        if self.api_key.is_empty() {
            return Err(LlmError::Permanent(anyhow::anyhow!(
                "ANTHROPIC_API_KEY not set"
            )));
        }
        let started = Instant::now();
        let res = self
            .http
            .post(format!("{}/v1/messages", self.base_url))
            .header("x-api-key", &self.api_key)
            .header("anthropic-version", "2023-06-01")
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
            return Err(classify_http(status, &text, "anthropic"));
        }
        let v: Value = serde_json::from_str(&text).map_err(|e| LlmError::Transient(e.into()))?;
        let Some(args) = tool_input(&v) else {
            return Err(LlmError::Transient(anyhow::anyhow!(
                "anthropic response had no tool_use block"
            )));
        };
        let mut out = parse_model_json(args).map_err(LlmError::Transient)?;
        out.provider = "claude".into();
        out.model = v
            .get("model")
            .and_then(|m| m.as_str())
            .unwrap_or(&self.model)
            .to_string();
        out.input_tokens = v
            .pointer("/usage/input_tokens")
            .and_then(|n| n.as_i64())
            .map(|n| n as i32);
        out.output_tokens = v
            .pointer("/usage/output_tokens")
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
    fn request_forces_the_tool_and_extracts_its_input() {
        let p = ClaudeProvider::new(&Config::for_tests("postgres://x", "http://crm"));
        let body = p.request_body(&LlmInput {
            channel: "sms".into(),
            text: "hi".into(),
            client_name: None,
        });
        assert_eq!(body["tool_choice"]["name"], TOOL);
        assert_eq!(body["tools"][0]["input_schema"]["type"], "object");
        let resp = json!({"content": [{"type": "text", "text": "x"}, {"type": "tool_use", "name": TOOL, "input": {"a": 1}}]});
        assert_eq!(tool_input(&resp).unwrap()["a"], 1);
    }
}
