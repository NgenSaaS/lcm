//! Per-enquiry compliance: document readiness derived from the enquiry, "apply checklist" to a
//! customs job, and a compliance pack PDF.

use crate::routes::customs::{apply_patch, create_job_in_tx, load_job};
use crate::routes::spa_missing::{readiness_payload, validate_gstin, validate_iec};
use crate::routes::staff::{require_staff, rls_error, tenant_tx};
use crate::state::AppState;
use axum::extract::{Path, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use serde_json::{json, Value};

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/api/compliance/enquiries/{id}/readiness",
            get(enquiry_readiness),
        )
        .route(
            "/api/compliance/enquiries/{id}/apply-checklist",
            post(apply_checklist),
        )
        .route("/api/compliance/enquiries/{id}/pack.pdf", get(pack_pdf))
}

fn err(status: StatusCode, detail: impl Into<String>) -> Response {
    (status, Json(json!({ "detail": detail.into() }))).into_response()
}

fn s<'a>(v: &'a Value, k: &str) -> Option<&'a str> {
    v.get(k)
        .and_then(|x| x.as_str())
        .map(str::trim)
        .filter(|x| !x.is_empty())
}

/// Readiness for one enquiry: the generic checklist for its direction/mode/DG flag plus
/// enquiry-specific gaps (HS code, UN number / class for DG, GSTIN / IEC validity).
pub fn enquiry_readiness_value(enq: &Value, client: Option<&Value>) -> Value {
    let direction = match s(enq, "shipmentType") {
        Some("export") => "export",
        _ => "import",
    };
    let mode = s(enq, "serviceType")
        .filter(|m| matches!(*m, "air" | "sea" | "road" | "multimodal"))
        .unwrap_or("sea");
    let dg = s(enq, "dangerousGoods") == Some("yes");
    let mut out = readiness_payload(direction, mode, dg);
    let mut gaps = Vec::new();
    if s(enq, "hsCode").is_none() {
        gaps.push("HS code is missing");
    }
    if dg && s(enq, "unNumber").is_none() {
        gaps.push("UN number is missing for dangerous goods");
    }
    if dg && s(enq, "imoClass").is_none() {
        gaps.push("IMO / IATA class is missing for dangerous goods");
    }
    let gst_src = s(enq, "gstTaxId").or_else(|| client.and_then(|c| s(c, "gstTaxId")));
    let iec_src = client.and_then(|c| s(c, "iecCode"));
    let gstin = validate_gstin(gst_src);
    let iec = validate_iec(iec_src);
    if gst_src.is_some() && gstin.get("ok") != Some(&json!(true)) {
        gaps.push("GSTIN looks invalid");
    }
    if direction == "export" && iec_src.is_none() {
        gaps.push("Client IEC code is missing (needed for export filing)");
    } else if iec_src.is_some() && iec.get("ok") != Some(&json!(true)) {
        gaps.push("IEC code looks invalid");
    }
    if let Some(o) = out.as_object_mut() {
        o.insert(
            "enquiryId".into(),
            enq.get("id").cloned().unwrap_or(Value::Null),
        );
        o.insert(
            "enquiryRef".into(),
            enq.get("enquiryId").cloned().unwrap_or(Value::Null),
        );
        o.insert("gaps".into(), json!(gaps));
        o.insert("validation".into(), json!({"gstin": gstin, "iec": iec}));
    }
    out
}

#[allow(clippy::result_large_err)] // axum Response as the error is intentional (Clippy 1.100+ also checks async fns)
async fn load<'a>(
    state: &'a AppState,
    tenant: &str,
    id: &str,
) -> Result<(sqlx::Transaction<'a, sqlx::Postgres>, Value, Option<Value>), Response> {
    let mut tx = tenant_tx(state, tenant)
        .await
        .map_err(|e| e.into_response())?;
    let enq: Option<Value> = sqlx::query_scalar("SELECT data FROM v_enquiries WHERE id = $1")
        .bind(id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| {
            tracing::error!(error = %e, "enquiry load");
            err(StatusCode::INTERNAL_SERVER_ERROR, "Request failed")
        })?;
    let Some(enq) = enq else {
        return Err(err(StatusCode::NOT_FOUND, "Enquiry not found"));
    };
    let client: Option<Value> = match s(&enq, "clientId") {
        Some(c) => sqlx::query_scalar("SELECT data FROM v_clients WHERE id = $1")
            .bind(c)
            .fetch_optional(&mut *tx)
            .await
            .ok()
            .flatten(),
        None => None,
    };
    Ok((tx, enq, client))
}

async fn enquiry_readiness(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    match load(&state, &user.tenant_id, &id).await {
        Ok((_tx, enq, client)) => {
            Json(enquiry_readiness_value(&enq, client.as_ref())).into_response()
        }
        Err(r) => r,
    }
}

/// Put the enquiry's checklist on its open customs job (creating a draft job if there is none).
/// Existing "attached" ticks are kept for documents that stay on the list.
async fn apply_checklist(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let (mut tx, enq, client) = match load(&state, &user.tenant_id, &id).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    let readiness = enquiry_readiness_value(&enq, client.as_ref());
    let docs = readiness["documents"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let existing: Option<(String, Option<Value>)> = sqlx::query_as(
        "SELECT id, doc_checklist FROM customs_jobs WHERE enquiry_id = $1 AND status NOT IN ('cancelled','cleared') ORDER BY created_at DESC LIMIT 1",
    )
    .bind(&id)
    .fetch_optional(&mut *tx)
    .await
    .ok()
    .flatten();
    let attached: std::collections::HashSet<String> = existing
        .as_ref()
        .and_then(|(_, c)| c.as_ref())
        .and_then(|c| c.as_array())
        .map(|rows| {
            rows.iter()
                .filter(|r| r.get("attached") == Some(&json!(true)))
                .filter_map(|r| r.get("code").and_then(|v| v.as_str()).map(str::to_string))
                .collect()
        })
        .unwrap_or_default();
    let checklist: Vec<Value> = docs
        .iter()
        .map(|d| {
            let code = d.get("code").and_then(|v| v.as_str()).unwrap_or("");
            json!({"code": code, "label": d.get("label"), "level": d.get("level"), "attached": attached.contains(code)})
        })
        .collect();
    let job_id = match existing {
        Some((jid, _)) => {
            if let Err(r) = apply_patch(
                &mut tx,
                &jid,
                &user.id,
                None,
                None,
                Default::default(),
                Some(json!(checklist)),
            )
            .await
            {
                return r;
            }
            jid
        }
        None => match create_job_in_tx(
            &mut tx,
            &user.id,
            None,
            Some(&id),
            None,
            None,
            None,
            Some(json!(checklist)),
        )
        .await
        {
            Ok(j) => j,
            Err(r) => return r,
        },
    };
    let job = load_job(&mut tx, &job_id).await;
    if let Err(e) = tx.commit().await {
        return rls_error(&e).into_response();
    }
    match job {
        Ok(Some(j)) => Json(json!({"job": j, "documents": checklist.len()})).into_response(),
        _ => err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Checklist applied but the job could not be read back",
        ),
    }
}

fn esc(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

pub fn pack_html(enq: &Value, readiness: &Value, company: &str) -> String {
    let v = |k: &str| esc(s(enq, k).unwrap_or("—"));
    let rows: String = readiness["documents"]
        .as_array()
        .map(|d| {
            d.iter()
                .map(|x| {
                    format!(
                        "<tr><td>{}</td><td class=\"lvl {}\">{}</td><td class=\"box\"></td></tr>",
                        esc(x["label"].as_str().unwrap_or("")),
                        esc(x["level"].as_str().unwrap_or("")),
                        esc(x["level"].as_str().unwrap_or("")),
                    )
                })
                .collect()
        })
        .unwrap_or_default();
    let gaps: String = readiness["gaps"]
        .as_array()
        .map(|g| {
            g.iter()
                .filter_map(|x| x.as_str())
                .map(|x| format!("<li>{}</li>", esc(x)))
                .collect()
        })
        .unwrap_or_default();
    let dg: String = readiness["dg"]["warnings"]
        .as_array()
        .map(|g| {
            g.iter()
                .filter_map(|x| x.as_str())
                .map(|x| format!("<li>{}</li>", esc(x)))
                .collect()
        })
        .unwrap_or_default();
    format!(
        r#"<!doctype html><html><head><meta charset="utf-8"><style>
@page {{ size: A4; margin: 18mm; }}
body {{ font-family: sans-serif; font-size: 10.5pt; color: #111827; }}
h1 {{ font-size: 16pt; margin: 0 0 2mm; }} h2 {{ font-size: 11pt; margin: 6mm 0 2mm; border-bottom: 1px solid #d1d5db; }}
table {{ width: 100%; border-collapse: collapse; }} td, th {{ border: 1px solid #d1d5db; padding: 4px 6px; text-align: left; }}
.kv td:first-child {{ width: 32%; color: #4b5563; }} .lvl.required {{ color: #b91c1c; font-weight: bold; }}
.box {{ width: 14mm; }} .muted {{ color: #6b7280; font-size: 9pt; }}
</style></head><body>
<h1>Compliance pack</h1>
<div class="muted">{company} · Enquiry {ref_} · generated {date}</div>
<h2>Shipment</h2>
<table class="kv">
<tr><td>Customer</td><td>{customer}</td></tr>
<tr><td>Direction / mode</td><td>{direction} / {mode}</td></tr>
<tr><td>Route</td><td>{origin}, {ocountry} → {dest}, {dcountry}</td></tr>
<tr><td>Commodity</td><td>{commodity}</td></tr>
<tr><td>HS code</td><td>{hs}</td></tr>
<tr><td>Incoterms</td><td>{inco}</td></tr>
<tr><td>Dangerous goods</td><td>{dgflag} (UN {un}, class {imo})</td></tr>
</table>
<h2>Document checklist — {summary}</h2>
<table><tr><th>Document</th><th>Level</th><th>Received</th></tr>{rows}</table>
{gaps_block}{dg_block}
<p class="muted">This checklist is guidance generated from the enquiry details. Confirm requirements with your customs broker (CHA) for the specific shipment.</p>
</body></html>"#,
        company = esc(company),
        ref_ = v("enquiryId"),
        date = chrono::Utc::now().format("%Y-%m-%d"),
        customer = v("customerCompanyName"),
        direction = esc(readiness["direction"].as_str().unwrap_or("")),
        mode = esc(readiness["mode"].as_str().unwrap_or("")),
        origin = v("originCity"),
        ocountry = v("originCountry"),
        dest = v("destCity"),
        dcountry = v("destCountry"),
        commodity = v("commodityDescription"),
        hs = v("hsCode"),
        inco = v("incoterms"),
        dgflag = v("dangerousGoods"),
        un = v("unNumber"),
        imo = v("imoClass"),
        summary = esc(readiness["summary"].as_str().unwrap_or("")),
        rows = rows,
        gaps_block = if gaps.is_empty() {
            String::new()
        } else {
            format!("<h2>Open points</h2><ul>{gaps}</ul>")
        },
        dg_block = if dg.is_empty() {
            String::new()
        } else {
            format!("<h2>Dangerous goods</h2><ul>{dg}</ul>")
        },
    )
}

async fn pack_pdf(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let (mut tx, enq, client) = match load(&state, &user.tenant_id, &id).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    let company: String = sqlx::query_scalar(
        "SELECT name FROM tenants WHERE id = current_setting('app.tenant_id', true)",
    )
    .fetch_optional(&mut *tx)
    .await
    .ok()
    .flatten()
    .unwrap_or_default();
    drop(tx);
    let readiness = enquiry_readiness_value(&enq, client.as_ref());
    let html = pack_html(&enq, &readiness, &company);
    match lcm_integrations::WeasyPrintClient::from_env()
        .render_html(&html, "")
        .await
    {
        Ok(bytes) => {
            let name = format!(
                "compliance-pack-{}.pdf",
                crate::brevo::safe_filename(s(&enq, "enquiryId").unwrap_or(&id))
            );
            (
                [
                    (header::CONTENT_TYPE, "application/pdf".to_string()),
                    (
                        header::CONTENT_DISPOSITION,
                        format!("attachment; filename=\"{name}\""),
                    ),
                ],
                bytes,
            )
                .into_response()
        }
        Err(e) => {
            tracing::error!(error = %format!("{e:#}"), "compliance pack render failed");
            err(
                StatusCode::BAD_GATEWAY,
                "The PDF service is unavailable. Try again shortly.",
            )
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn readiness_from_enquiry() {
        let enq = json!({"id": "e1", "enquiryId": "ENQ-1", "shipmentType": "export", "serviceType": "air",
                         "dangerousGoods": "yes", "unNumber": "UN1263"});
        let r = enquiry_readiness_value(&enq, Some(&json!({"iecCode": ""})));
        assert_eq!(r["direction"], "export");
        assert_eq!(r["mode"], "air");
        let gaps: Vec<&str> = r["gaps"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|g| g.as_str())
            .collect();
        assert!(gaps.contains(&"HS code is missing"));
        assert!(gaps.iter().any(|g| g.contains("IMO")));
        assert!(gaps.iter().any(|g| g.contains("IEC")));
        assert!(r["documents"]
            .as_array()
            .unwrap()
            .iter()
            .any(|d| d["code"] == "awb"));
    }

    #[test]
    fn pack_html_escapes() {
        let enq = json!({"enquiryId": "<x>", "customerCompanyName": "A & B"});
        let r = enquiry_readiness_value(&enq, None);
        let html = pack_html(&enq, &r, "<Co>");
        assert!(
            html.contains("&lt;x&gt;") && html.contains("A &amp; B") && html.contains("&lt;Co&gt;")
        );
        assert!(!html.contains("<x>"));
    }
}
