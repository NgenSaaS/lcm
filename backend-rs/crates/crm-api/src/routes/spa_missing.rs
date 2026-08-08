//! SPA routes that were still 404 after the Rust cutover (brevo, drafts, demo status, compliance).

use crate::routes::staff::require_staff;
use crate::state::AppState;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use serde::Deserialize;
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/app/enquiry-drafts", get(list_enquiry_drafts))
        .route(
            "/api/app/enquiry-drafts/{id}/accept",
            post(accept_enquiry_draft),
        )
        .route(
            "/api/app/enquiry-drafts/{id}/reject",
            post(reject_enquiry_draft),
        )
        .route("/api/admin/demo-data/status", get(demo_data_status))
        .route("/api/admin/demo-data/seed", post(demo_data_seed))
        .route(
            "/api/admin/demo-data",
            axum::routing::delete(demo_data_remove),
        )
        .route("/api/compliance/hs-codes", get(hs_codes))
        .route("/api/compliance/readiness", get(compliance_readiness))
        .route(
            "/api/app/onboarding",
            get(get_onboarding).patch(patch_onboarding),
        )
}

async fn list_enquiry_drafts(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let rows: Vec<(
        String,
        Option<serde_json::Value>,
        Option<String>,
        Option<String>,
    )> = sqlx::query_as(
        r#"SELECT id, proposed_json, source_message_id,
                  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
           FROM enquiry_drafts
           WHERE tenant_id = $1 AND status = 'pending'
           ORDER BY created_at DESC NULLS LAST
           LIMIT 100"#,
    )
    .bind(&user.tenant_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    let items: Vec<_> = rows
        .into_iter()
        .map(|(id, proposed, source, created)| {
            json!({
                "id": id,
                "proposed": proposed.unwrap_or(json!({})),
                "sourceMessageId": source,
                "createdAt": created,
            })
        })
        .collect();
    Json(json!({"items": items})).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AcceptBody {
    client_id: Option<String>,
    notes: Option<String>,
}

async fn accept_enquiry_draft(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<AcceptBody>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let draft: Option<(Option<serde_json::Value>,)> = sqlx::query_as(
        "SELECT proposed_json FROM enquiry_drafts WHERE id = $1 AND tenant_id = $2 AND status = 'pending'",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    let Some((proposed,)) = draft else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail": "Draft not found"})),
        )
            .into_response();
    };
    let enquiry_id = format!("e_{}", uuid::Uuid::new_v4().simple());
    let client_id = body.client_id;
    let notes = body.notes.or_else(|| {
        proposed.as_ref().and_then(|p| {
            p.get("notes")
                .or_else(|| p.get("subject"))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
        })
    });
    let contact_email = proposed
        .as_ref()
        .and_then(|p| p.get("fromEmail").and_then(|v| v.as_str()))
        .map(|s| s.to_string());
    let ins = sqlx::query(
        r#"INSERT INTO enquiries (id, tenant_id, client_id, enquiry_remarks, contact_email, created_at)
           VALUES ($1, $2, $3, $4, $5, NOW())"#,
    )
    .bind(&enquiry_id)
    .bind(&user.tenant_id)
    .bind(&client_id)
    .bind(&notes)
    .bind(&contact_email)
    .execute(&state.db)
    .await;
    if let Err(e) = ins {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }
    let _ = sqlx::query(
        r#"UPDATE enquiry_drafts SET status = 'accepted', reviewed_by_user_id = $2, enquiry_id = $3
           WHERE id = $1 AND tenant_id = $4"#,
    )
    .bind(&id)
    .bind(&user.id)
    .bind(&enquiry_id)
    .bind(&user.tenant_id)
    .execute(&state.db)
    .await;
    Json(json!({"draftId": id, "enquiryId": enquiry_id, "status": "accepted"})).into_response()
}

async fn reject_enquiry_draft(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let n = sqlx::query(
        r#"UPDATE enquiry_drafts SET status = 'rejected', reviewed_by_user_id = $2
           WHERE id = $1 AND tenant_id = $3"#,
    )
    .bind(&id)
    .bind(&user.id)
    .bind(&user.tenant_id)
    .execute(&state.db)
    .await
    .map(|r| r.rows_affected())
    .unwrap_or(0);
    if n == 0 {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail": "Draft not found"})),
        )
            .into_response();
    }
    Json(json!({"status": "rejected"})).into_response()
}

async fn demo_data_status(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let ver: Option<String> =
        sqlx::query_scalar("SELECT sample_data_version FROM demo_seed_marker WHERE tenant_id = $1")
            .bind(&user.tenant_id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten()
            .flatten();
    // Also treat lcm-seed sample client as “installed” for UI status.
    let has_sample: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM clients WHERE tenant_id = $1 AND id LIKE '%_sample_client')",
    )
    .bind(&user.tenant_id)
    .fetch_one(&state.db)
    .await
    .unwrap_or(false);
    let installed = ver.is_some() || has_sample;
    Json(json!({
        "installed": installed,
        "version": ver.unwrap_or_else(|| if has_sample { "lcm-seed".into() } else { String::new() }),
    }))
    .into_response()
}

async fn demo_data_seed(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    if let Err(e) = require_staff(&state, &headers, &jar).await {
        return e.into_response();
    }
    // Full curated seed is Python DEMO_BULK_COUNT (compose profile seed-full).
    Json(json!({
        "ok": false,
        "detail": "Use: docker compose --profile seed-full run --rm -e DEMO_BULK_COUNT=75 demo-seed-full  (or --profile seed for thin lcm-seed)",
        "staffUsersCreated": 0
    }))
    .into_response()
}

async fn demo_data_remove(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let _ = sqlx::query("DELETE FROM demo_seed_marker WHERE tenant_id = $1")
        .bind(&user.tenant_id)
        .execute(&state.db)
        .await;
    Json(json!({"ok": true, "detail": "Demo marker cleared (sample_* rows not bulk-deleted from Rust)"})).into_response()
}

#[derive(Deserialize)]
struct HsQuery {
    q: Option<String>,
    limit: Option<i64>,
}

const HS_SAMPLE: &[(&str, &str)] = &[
    (
        "8471.30",
        "Portable automatic data processing machines (laptops)",
    ),
    ("8471.41", "Other automatic data processing machines"),
    ("8517.12", "Telephones for cellular networks (smartphones)"),
    (
        "8517.62",
        "Machines for reception, conversion and transmission of data",
    ),
    ("8528.72", "Reception apparatus for television"),
    (
        "8703.23",
        "Motor cars with spark-ignition engine 1500-3000 cc",
    ),
    ("8708.29", "Parts and accessories of motor vehicle bodies"),
    ("3004.90", "Medicaments put up in measured doses"),
    ("3002.15", "Immunological products"),
    ("6203.42", "Men's or boys' trousers of cotton"),
    ("6109.10", "T-shirts of cotton"),
    ("6402.99", "Footwear with outer soles of rubber/plastics"),
    ("9403.60", "Wooden furniture"),
    ("9401.61", "Upholstered seats with wooden frames"),
    ("3926.90", "Articles of plastics"),
    (
        "3901.10",
        "Polyethylene having a specific gravity of less than 0.94",
    ),
    ("7208.51", "Flat-rolled products of iron or non-alloy steel"),
    (
        "7308.90",
        "Structures and parts of structures of iron or steel",
    ),
    ("8414.51", "Table, floor, wall, window, ceiling fans"),
    ("8418.10", "Combined refrigerator-freezers"),
    ("8504.40", "Static converters"),
    ("8507.60", "Lithium-ion accumulators"),
    (
        "9018.90",
        "Instruments and appliances used in medical sciences",
    ),
    ("9027.80", "Instruments for physical or chemical analysis"),
    ("2204.21", "Wine in containers holding 2 litres or less"),
    ("0901.11", "Coffee, not roasted, not decaffeinated"),
    ("1006.30", "Semi-milled or wholly milled rice"),
    ("2710.19", "Petroleum oils and preparations"),
    ("3824.99", "Prepared binders; chemical products nes"),
    ("4202.92", "Travel bags and similar containers"),
];

async fn hs_codes(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Query(q): Query<HsQuery>,
) -> impl IntoResponse {
    if let Err(e) = require_staff(&state, &headers, &jar).await {
        return e.into_response();
    }
    let limit = q.limit.unwrap_or(20).clamp(1, 50) as usize;
    let query = q.q.unwrap_or_default().trim().to_lowercase();
    let items: Vec<_> = HS_SAMPLE
        .iter()
        .filter(|(code, desc)| {
            if query.is_empty() {
                return true;
            }
            let hay = format!("{code} {desc}").to_lowercase();
            hay.contains(&query) || code.replace('.', "").starts_with(&query.replace('.', ""))
        })
        .take(limit)
        .map(|(code, desc)| json!({"code": code, "description": desc}))
        .collect();
    Json(json!({"items": items})).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReadinessQuery {
    direction: Option<String>,
    mode: Option<String>,
    dangerous_goods: Option<bool>,
}

async fn compliance_readiness(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Query(q): Query<ReadinessQuery>,
) -> impl IntoResponse {
    if let Err(e) = require_staff(&state, &headers, &jar).await {
        return e.into_response();
    }
    let mut direction = q
        .direction
        .unwrap_or_else(|| "import".into())
        .to_lowercase();
    if direction != "import" && direction != "export" {
        direction = "import".into();
    }
    let mut mode = q.mode.unwrap_or_else(|| "sea".into()).to_lowercase();
    if !matches!(mode.as_str(), "air" | "sea" | "road" | "multimodal") {
        mode = "sea".into();
    }
    let dg = q.dangerous_goods.unwrap_or(false);

    let mut docs = vec![
        json!({"code": "commercial_invoice", "label": "Commercial invoice", "level": "required"}),
        json!({"code": "packing_list", "label": "Packing list", "level": "required"}),
    ];
    match mode.as_str() {
        "air" => {
            docs.push(json!({"code": "awb", "label": "Air waybill (AWB)", "level": "required"}))
        }
        "road" => docs
            .push(json!({"code": "cmr_eway", "label": "CMR / e-way bill", "level": "recommended"})),
        "multimodal" => {
            docs.push(json!({"code": "bill_of_lading", "label": "Bill of lading / MTD (sea leg)", "level": "recommended"}));
            docs.push(
                json!({"code": "awb", "label": "Air waybill (air leg)", "level": "recommended"}),
            );
            docs.push(json!({"code": "cmr_eway", "label": "CMR / e-way (road leg)", "level": "recommended"}));
        }
        _ => docs.push(
            json!({"code": "bill_of_lading", "label": "Bill of lading (BL)", "level": "required"}),
        ),
    }
    let co_level = if direction == "import" {
        "recommended"
    } else {
        "required"
    };
    docs.push(json!({"code": "certificate_of_origin", "label": "Certificate of origin", "level": co_level}));
    docs.push(
        json!({"code": "insurance", "label": "Insurance certificate", "level": "recommended"}),
    );
    let msds_level = if dg { "required" } else { "optional" };
    docs.push(json!({
        "code": "msds",
        "label": "MSDS (if DG)",
        "level": msds_level,
        "hint": if dg { json!("Required when cargo is classified as dangerous goods") } else { json!(null) }
    }));
    if direction == "import" {
        docs.push(json!({"code": "bill_of_entry_support", "label": "BE supporting docs", "level": "recommended"}));
    } else {
        docs.push(json!({"code": "shipping_bill_support", "label": "SB supporting docs", "level": "recommended"}));
    }

    let required_count = docs
        .iter()
        .filter(|d| d.get("level").and_then(|v| v.as_str()) == Some("required"))
        .count();
    let total = docs.len();
    let dg_block = if dg {
        json!({
            "active": true,
            "warnings": [
                "UN number is recommended when dangerous goods are declared",
                "IMO / IATA class is recommended when dangerous goods are declared"
            ],
            "message": "Dangerous goods checklist active"
        })
    } else {
        json!({"active": false, "warnings": [], "message": null})
    };

    Json(json!({
        "direction": direction,
        "mode": mode,
        "dangerousGoods": dg,
        "documents": docs,
        "requiredCount": required_count,
        "summary": format!("{required_count} required · {total} total for {direction}/{mode}"),
        "dg": dg_block
    }))
    .into_response()
}

/// Soft stub — platform admins have no tenant onboarding checklist.
async fn get_onboarding(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if user.is_platform_admin || user.tenant_id.is_empty() {
        return Json(json!({ "complete": true })).into_response();
    }
    Json(json!({
        "complete": false,
        "brandingDone": false,
        "usersInvited": false,
        "brevoSenderDone": false,
        "clientsImported": false,
        "firstEnquiry": false,
        "firstQuote": false,
    }))
    .into_response()
}

async fn patch_onboarding(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let _ = user;
    Json(json!({ "complete": true })).into_response()
}
