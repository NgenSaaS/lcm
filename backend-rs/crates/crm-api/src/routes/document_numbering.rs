//! Settings → Document numbering, stored on the server for the whole workspace.
//!
//! `GET  /api/settings/document-numbering` — format, last number and a preview of the next number
//!   for enquiries, quotations and invoices (all staff; `canEdit` for admin / boss).
//! `PUT  /api/settings/document-numbering` — admin / boss. Body: `{ "modules": { "enquiry": {
//!   "prefix", "suffix", "digits", "appendDate", "datePattern", "separator", "timeZone",
//!   "nextNumber" } } }`; every field optional, unknown document types refused, everything is
//!   validated before anything is written.
//!
//! Numbers themselves are taken by `lcm_enquiry::numbering::next_code` when a record is created.
use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use axum_extra::extract::CookieJar;
use lcm_enquiry::numbering::{self, Convention, DocKind};
use serde_json::{json, Map, Value};
use sqlx::{Postgres, Transaction};

use crate::{routes::staff::require_staff, AppState};

pub fn router() -> Router<AppState> {
    Router::new().route(
        "/api/settings/document-numbering",
        get(get_numbering).put(put_numbering),
    )
}

fn is_manager(role: &str, is_super: bool) -> bool {
    is_super || role == "admin" || role == "boss"
}

fn bad(msg: impl Into<String>) -> axum::response::Response {
    (StatusCode::BAD_REQUEST, Json(json!({"detail": msg.into()}))).into_response()
}

fn server_error(e: anyhow::Error) -> axum::response::Response {
    tracing::error!(error = %e, "document numbering");
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        Json(json!({"detail": "Could not load document numbering."})),
    )
        .into_response()
}

async fn current(
    tx: &mut Transaction<'_, Postgres>,
    tenant: &str,
    kind: DocKind,
) -> anyhow::Result<(Convention, i64, bool)> {
    Ok(match numbering::load(tx, tenant, kind).await? {
        Some((c, last)) => (c, last, true),
        None => (
            Convention::default_for(kind),
            numbering::existing_max(tx, tenant, kind).await?,
            false,
        ),
    })
}

async fn payload(
    tx: &mut Transaction<'_, Postgres>,
    tenant: &str,
    can_edit: bool,
) -> anyhow::Result<Value> {
    let mut modules = Map::new();
    for kind in DocKind::ALL {
        let (conv, last, configured) = current(tx, tenant, kind).await?;
        let day = numbering::today_in(tx, &conv.time_zone).await?;
        let mut v = serde_json::to_value(&conv)?;
        if let Some(o) = v.as_object_mut() {
            o.insert("lastNumber".into(), json!(last));
            o.insert("nextNumber".into(), json!(last + 1));
            o.insert(
                "nextPreview".into(),
                json!(numbering::format_code(&conv, last + 1, day)),
            );
            o.insert("configured".into(), json!(configured));
        }
        modules.insert(kind.key().into(), v);
    }
    Ok(json!({ "canEdit": can_edit, "modules": modules }))
}

pub async fn get_numbering(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let mut tx = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let can_edit = is_manager(&user.role, user.is_super_user);
    match payload(&mut tx, &user.tenant_id, can_edit).await {
        Ok(v) => {
            let _ = tx.commit().await;
            Json(v).into_response()
        }
        Err(e) => server_error(e),
    }
}

/// Apply the fields present in `patch` over `base`. Returns the new next number when given.
fn merge(
    base: &Convention,
    patch: &Map<String, Value>,
) -> Result<(Convention, Option<i64>), String> {
    let mut c = base.clone();
    let text = |k: &str| -> Result<Option<String>, String> {
        match patch.get(k) {
            None => Ok(None),
            Some(Value::Null) => Ok(Some(String::new())),
            Some(Value::String(s)) => Ok(Some(s.trim().to_string())),
            Some(_) => Err(format!("{k} must be text")),
        }
    };
    if let Some(v) = text("prefix")? {
        c.prefix = v;
    }
    if let Some(v) = text("suffix")? {
        c.suffix = v;
    }
    if let Some(v) = text("datePattern")? {
        c.date_pattern = v;
    }
    if let Some(v) = text("timeZone")? {
        c.time_zone = v;
    }
    if let Some(v) = patch.get("separator") {
        // Not trimmed: a space is a valid separator.
        c.separator = v.as_str().ok_or("separator must be text")?.to_string();
    }
    if let Some(v) = patch.get("digits") {
        let n = v
            .as_i64()
            .or_else(|| v.as_str().and_then(|s| s.trim().parse().ok()))
            .ok_or("Digits must be a whole number")?;
        c.digits = i16::try_from(n).map_err(|_| "Digits must be between 1 and 12")?;
    }
    if let Some(v) = patch.get("appendDate") {
        c.append_date = v.as_bool().ok_or("appendDate must be true or false")?;
    }
    let next = match patch.get("nextNumber") {
        None | Some(Value::Null) => None,
        Some(v) => {
            let n = v
                .as_i64()
                .or_else(|| v.as_str().and_then(|s| s.trim().parse().ok()))
                .ok_or("The next number must be a whole number")?;
            if !(1..=999_999_999_999).contains(&n) {
                return Err("The next number must be between 1 and 999999999999".into());
            }
            Some(n)
        }
    };
    c.validate()?;
    Ok((c, next))
}

pub async fn put_numbering(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if !is_manager(&user.role, user.is_super_user) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({"detail": "Only admins and managers can change document numbering."})),
        )
            .into_response();
    }
    let Some(modules) = body.get("modules").and_then(Value::as_object) else {
        return bad("Send { modules: { enquiry | quotation | invoice: {...} } }");
    };
    let mut tx = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    // Validate everything first.
    let mut changes = Vec::new();
    for (key, patch) in modules {
        let Some(kind) = DocKind::parse(key) else {
            return bad(format!("Unknown document type: {key}"));
        };
        let Some(patch) = patch.as_object() else {
            return bad(format!("{key} must be an object"));
        };
        let base = match current(&mut tx, &user.tenant_id, kind).await {
            Ok((c, _, _)) => c,
            Err(e) => return server_error(e),
        };
        let (conv, next) = match merge(&base, patch) {
            Ok(x) => x,
            Err(msg) => return bad(msg),
        };
        match numbering::is_known_time_zone(&mut tx, &conv.time_zone).await {
            Ok(true) => {}
            Ok(false) => return bad(format!("Unknown time zone: {}", conv.time_zone)),
            Err(e) => return server_error(e),
        }
        changes.push((kind, conv, next));
    }
    let result: anyhow::Result<Value> = async {
        for (kind, conv, next) in &changes {
            numbering::save(&mut tx, &user.tenant_id, *kind, conv, *next, &user.id).await?;
        }
        payload(&mut tx, &user.tenant_id, true).await
    }
    .await;
    match result {
        Ok(v) => match tx.commit().await {
            Ok(()) => Json(v).into_response(),
            Err(e) => crate::routes::staff::rls_error(&e).into_response(),
        },
        Err(e) => server_error(e),
    }
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn merges_partial_changes_and_validates() {
        let base = Convention::default_for(DocKind::Invoice);
        let patch =
            json!({"prefix": " TAX ", "digits": "4", "appendDate": false, "nextNumber": 501});
        let (c, next) = merge(&base, patch.as_object().unwrap()).unwrap();
        assert_eq!(c.prefix, "TAX");
        assert_eq!(c.digits, 4);
        assert!(!c.append_date);
        assert_eq!(next, Some(501));
        assert_eq!(c.date_pattern, base.date_pattern);

        for bad_patch in [
            json!({"digits": 0}),
            json!({"digits": "many"}),
            json!({"datePattern": "YY"}),
            json!({"nextNumber": 0}),
            json!({"appendDate": "yes"}),
            json!({"prefix": 5}),
        ] {
            assert!(
                merge(&base, bad_patch.as_object().unwrap()).is_err(),
                "{bad_patch}"
            );
        }
    }
}
