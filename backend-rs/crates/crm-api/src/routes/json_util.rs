//! Helpers to match Python FastAPI JSON contracts.

use serde_json::{json, Map, Value};

/// Flatten a view row the way Python `_view_row_to_api` does: merge `data` and set `id`.
pub fn flatten_view(id: &str, data: Value) -> Value {
    let mut obj: Map<String, Value> = match data {
        Value::Object(m) => m,
        other => {
            let mut m = Map::new();
            m.insert("data".into(), other);
            m
        }
    };
    obj.insert("id".into(), json!(id));
    Value::Object(obj)
}

/// Merge an extra camelCase field into a flattened object.
pub fn with_field(mut item: Value, key: &str, value: Value) -> Value {
    if let Some(obj) = item.as_object_mut() {
        obj.insert(key.into(), value);
    }
    item
}

pub const ALWAYS_ON_MODULES: &[&str] = &["dashboard", "users", "settings", "help", "platform"];

pub const TOGGLEABLE_MODULES: &[&str] = &[
    "clients",
    "enquiries",
    "quotations",
    "invoices",
    "shipments",
    "carrier_intel",
    "client_portal",
    "reports",
    "bulk_import",
    "doc_ingest",
    "email_templates",
    "customs_partner",
    "compliance_toolkit",
    "accounting_sync",
    "tally_agent",
];

/// Paid add-ons: off until the platform switches them on for a workspace.
const OPT_IN_MODULES: &[&str] = &["tally_agent"];

/// The platform's own workspace: every module is always on there, whatever its switches say.
pub async fn is_platform_workspace(db: &sqlx::PgPool, tenant_id: &str) -> bool {
    !tenant_id.is_empty()
        && crate::routes::platform_admin::management_tenant_id(db)
            .await
            .as_deref()
            == Some(tenant_id)
}

/// Resolve enabled module codes for `/me` (always-on ∪ enabled toggleable rows).
pub async fn enabled_modules_for_tenant(db: &sqlx::PgPool, tenant_id: &str) -> Vec<String> {
    if is_platform_workspace(db, tenant_id).await {
        let mut all: Vec<String> = ALWAYS_ON_MODULES
            .iter()
            .chain(TOGGLEABLE_MODULES.iter())
            .map(|s| (*s).to_string())
            .collect();
        all.sort();
        return all;
    }
    let rows: Vec<(String, bool)> =
        sqlx::query_as("SELECT module_code, enabled FROM tenant_modules WHERE tenant_id = $1")
            .bind(tenant_id)
            .fetch_all(db)
            .await
            .unwrap_or_default();

    let mut map: std::collections::HashMap<&str, bool> = TOGGLEABLE_MODULES
        .iter()
        .map(|c| (*c, !OPT_IN_MODULES.contains(c)))
        .collect();
    for (code, enabled) in &rows {
        if map.contains_key(code.as_str()) {
            map.insert(code.as_str(), *enabled);
        }
    }

    let mut out: Vec<String> = ALWAYS_ON_MODULES.iter().map(|s| (*s).to_string()).collect();
    for code in TOGGLEABLE_MODULES {
        if map.get(code).copied().unwrap_or(true) {
            out.push((*code).to_string());
        }
    }
    out.sort();
    out
}

pub fn empty_reports_bundle(preset: &str) -> Value {
    json!({
        "preset": preset,
        "range": { "from": null, "to": null },
        "kpis": {
            "newClients": 0,
            "enquiries": 0,
            "quotations": 0,
            "invoices": 0,
            "pipelineValue": 0,
            "quotedValue": 0,
            "wonQuoteValue": 0,
            "billed": 0,
            "collected": 0,
            "outstanding": 0,
            "quotedEnquiries": 0,
            "conversionRate": 0
        },
        "salesLeaderboard": [],
        "byService": [],
        "byTemplate": [],
        "byStatus": [],
        "quoteStatus": [],
        "invPay": [],
        "trend": [],
        "topClients": [],
        "overdue": { "overdueCount": 0, "overdueAmount": 0, "openCount": 0 },
        "aging": [],
        "funnel": {
            "enquiries": 0,
            "enquiriesWithQuote": 0,
            "quotations": 0,
            "quotationsAccepted": 0,
            "quotationsRejected": 0,
            "invoices": 0
        },
        "quoteOutcomes": [],
        "pricingLoad": [],
        "byShipment": [],
        "bySalesChannel": [],
        "byCustomerType": [],
        "topOrigins": [],
        "topDests": []
    })
}
