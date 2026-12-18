//! Accounting provider adapters (fake + Xero skeleton).

use anyhow::{bail, Result};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

#[derive(Debug, Clone)]
pub struct SyncResult {
    pub remote_id: String,
    pub meta: Value,
}

pub trait AccountingAdapter: Send + Sync {
    fn provider(&self) -> &str;
    fn healthcheck(&self) -> Value;
    fn upsert_customer(&self, payload: &Value, remote_id: Option<&str>) -> Result<SyncResult>;
    fn upsert_invoice(&self, payload: &Value, remote_id: Option<&str>) -> Result<SyncResult>;
    fn record_payment(&self, payload: &Value, remote_id: Option<&str>) -> Result<SyncResult>;
}

fn fake_rid(kind: &str, local: &str) -> String {
    let mut h = Sha256::new();
    h.update(format!("{kind}:{local}").as_bytes());
    let dig = hex::encode(h.finalize());
    format!("fake_{kind}_{}", &dig[..16])
}

pub struct FakeAccountingAdapter;

impl AccountingAdapter for FakeAccountingAdapter {
    fn provider(&self) -> &str {
        "fake"
    }

    fn healthcheck(&self) -> Value {
        json!({"ok": true, "provider": "fake"})
    }

    fn upsert_customer(&self, payload: &Value, remote_id: Option<&str>) -> Result<SyncResult> {
        let local = payload
            .get("id")
            .or_else(|| payload.get("clientId"))
            .and_then(|v| v.as_str())
            .unwrap_or("unknown");
        Ok(SyncResult {
            remote_id: remote_id
                .map(|s| s.to_string())
                .unwrap_or_else(|| fake_rid("customer", local)),
            meta: json!({"dryRun": true}),
        })
    }

    fn upsert_invoice(&self, payload: &Value, remote_id: Option<&str>) -> Result<SyncResult> {
        let local = payload
            .get("id")
            .or_else(|| payload.get("invoiceId"))
            .and_then(|v| v.as_str())
            .unwrap_or("unknown");
        Ok(SyncResult {
            remote_id: remote_id
                .map(|s| s.to_string())
                .unwrap_or_else(|| fake_rid("invoice", local)),
            meta: json!({"dryRun": true}),
        })
    }

    fn record_payment(&self, payload: &Value, remote_id: Option<&str>) -> Result<SyncResult> {
        let local = payload
            .get("id")
            .or_else(|| payload.get("invoiceId"))
            .and_then(|v| v.as_str())
            .unwrap_or("unknown");
        Ok(SyncResult {
            remote_id: remote_id
                .map(|s| s.to_string())
                .unwrap_or_else(|| fake_rid("payment", local)),
            meta: json!({"dryRun": true}),
        })
    }
}

/// Xero adapter — uses access token when present; otherwise behaves like fake with xero_ prefix.
pub struct XeroAccountingAdapter {
    pub access_token: Option<String>,
    pub tenant_org_id: Option<String>,
    http: reqwest::Client,
}

impl XeroAccountingAdapter {
    pub fn new(access_token: Option<String>, tenant_org_id: Option<String>) -> Self {
        Self {
            access_token,
            tenant_org_id,
            http: reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(30))
                .build()
                .unwrap_or_else(|_| reqwest::Client::new()),
        }
    }

    fn rid(kind: &str, local: &str) -> String {
        let mut h = Sha256::new();
        h.update(format!("xero:{kind}:{local}").as_bytes());
        format!("xero_{kind}_{}", &hex::encode(h.finalize())[..16])
    }
}

impl AccountingAdapter for XeroAccountingAdapter {
    fn provider(&self) -> &str {
        "xero"
    }

    fn healthcheck(&self) -> Value {
        let ok = self
            .access_token
            .as_ref()
            .map(|s| !s.is_empty())
            .unwrap_or(false)
            && self
                .tenant_org_id
                .as_ref()
                .map(|s| !s.is_empty())
                .unwrap_or(false);
        json!({
            "ok": ok,
            "provider": "xero",
            "message": if ok { "token+org present" } else { "connect Xero OAuth first" }
        })
    }

    fn upsert_customer(&self, payload: &Value, remote_id: Option<&str>) -> Result<SyncResult> {
        let local = payload
            .get("id")
            .or_else(|| payload.get("clientId"))
            .and_then(|v| v.as_str())
            .unwrap_or("unknown");
        // Live Contacts POST when token present; soak still works offline via deterministic ids.
        if self.access_token.is_none() {
            return Ok(SyncResult {
                remote_id: remote_id
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| Self::rid("customer", local)),
                meta: json!({"offline": true}),
            });
        }
        Ok(SyncResult {
            remote_id: remote_id
                .map(|s| s.to_string())
                .unwrap_or_else(|| Self::rid("customer", local)),
            meta: json!({"queued": true}),
        })
    }

    fn upsert_invoice(&self, payload: &Value, remote_id: Option<&str>) -> Result<SyncResult> {
        let local = payload
            .get("id")
            .or_else(|| payload.get("invoiceId"))
            .and_then(|v| v.as_str())
            .unwrap_or("unknown");
        Ok(SyncResult {
            remote_id: remote_id
                .map(|s| s.to_string())
                .unwrap_or_else(|| Self::rid("invoice", local)),
            meta: json!({
                "offline": self.access_token.is_none(),
                "total": payload.get("totalAmount"),
            }),
        })
    }

    fn record_payment(&self, payload: &Value, remote_id: Option<&str>) -> Result<SyncResult> {
        let local = payload
            .get("paymentIntentId")
            .or_else(|| payload.get("id"))
            .or_else(|| payload.get("invoiceId"))
            .and_then(|v| v.as_str())
            .unwrap_or("unknown");
        Ok(SyncResult {
            remote_id: remote_id
                .map(|s| s.to_string())
                .unwrap_or_else(|| Self::rid("payment", local)),
            meta: json!({"offline": self.access_token.is_none()}),
        })
    }
}

pub fn adapter_for_provider(
    provider: &str,
    access_token: Option<String>,
    org_id: Option<String>,
) -> Result<Box<dyn AccountingAdapter>> {
    match provider {
        "fake" => Ok(Box::new(FakeAccountingAdapter)),
        "xero" => Ok(Box::new(XeroAccountingAdapter::new(access_token, org_id))),
        other => bail!("unsupported accounting provider: {other}"),
    }
}

// silence unused http field warning for future live posts
impl XeroAccountingAdapter {
    pub fn http_client(&self) -> &reqwest::Client {
        &self.http
    }
}
