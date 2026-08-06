//! Carrier intel — SPA routes for track, rates, Vizion, providers.

use crate::routes::staff::require_staff;
use crate::state::AppState;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use lcm_integrations::{carrier_env_configured, DhlClient, FedExClient};
use serde::Deserialize;
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/api/integrations/carrier-intel/providers",
            get(list_providers),
        )
        .route("/api/integrations/carriers/track", post(track_carrier))
        .route("/api/integrations/rates/search", post(rates_search))
        .route("/api/integrations/vizion/subscribe", post(vizion_subscribe))
        .route(
            "/api/integrations/positions/refresh",
            post(positions_refresh),
        )
        .route(
            "/api/integrations/cargoai/schedules",
            post(cargoai_schedules),
        )
        .route("/api/integrations/cargoai/book", post(cargoai_book))
        .route("/api/integrations/webhooks/vizion", post(vizion_webhook))
}

async fn list_providers(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    if let Err(e) = require_staff(&state, &headers, &jar).await {
        return e.into_response();
    }
    let providers = [
        ("fedex", "track"),
        ("dhl", "track"),
        ("searates", "rates"),
        ("vizion", "ocean_visibility"),
        ("cargoai", "air_schedules"),
        ("marinetraffic", "positions"),
        ("airlabs", "positions"),
    ]
    .into_iter()
    .map(|(code, kind)| {
        json!({
            "code": code,
            "kind": kind,
            "configured": carrier_env_configured(code),
        })
    })
    .collect::<Vec<_>>();
    Json(json!({"providers": providers})).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TrackBody {
    #[serde(alias = "carrierCode")]
    carrier: String,
    tracking_number: String,
    shipment_id: Option<String>,
    #[serde(default = "default_true")]
    apply_to_shipment: bool,
}

fn default_true() -> bool {
    true
}

async fn track_carrier(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<TrackBody>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let carrier = body.carrier.trim().to_lowercase();
    let mut result = match carrier.as_str() {
        "fedex" => {
            if let Some(client) = FedExClient::from_env() {
                match client.track(&body.tracking_number).await {
                    Ok(v) => v,
                    Err(e) => json!({
                        "provider": "fedex", "carrier": "fedex",
                        "trackingNumber": body.tracking_number,
                        "status": "error", "message": e.to_string(), "events": []
                    }),
                }
            } else {
                demo_track("fedex", &body.tracking_number)
            }
        }
        "dhl" => {
            if let Some(client) = DhlClient::from_env() {
                match client.track(&body.tracking_number).await {
                    Ok(v) => v,
                    Err(e) => json!({
                        "provider": "dhl", "carrier": "dhl",
                        "trackingNumber": body.tracking_number,
                        "status": "error", "message": e.to_string(), "events": []
                    }),
                }
            } else {
                demo_track("dhl", &body.tracking_number)
            }
        }
        other => demo_track(other, &body.tracking_number),
    };

    if body.apply_to_shipment {
        if let Some(ref sid) = body.shipment_id {
            let mapped = result
                .get("mappedStatusCode")
                .and_then(|v| v.as_str())
                .unwrap_or("in_transit")
                .to_string();
            let detail = result
                .get("statusDetail")
                .or_else(|| result.get("message"))
                .and_then(|v| v.as_str())
                .unwrap_or("Updated from carrier track")
                .to_string();
            let n = sqlx::query(
                r#"UPDATE shipments SET
                     status_code = $3,
                     location_label = $4,
                     tracking_number = $5,
                     carrier_code = $6,
                     last_status_at = NOW()
                   WHERE id = $1 AND tenant_id = $2"#,
            )
            .bind(sid)
            .bind(&user.tenant_id)
            .bind(&mapped)
            .bind(&detail)
            .bind(&body.tracking_number)
            .bind(&carrier)
            .execute(&state.db)
            .await
            .map(|r| r.rows_affected())
            .unwrap_or(0);
            if n > 0 {
                if let Some(obj) = result.as_object_mut() {
                    obj.insert(
                        "shipment".into(),
                        json!({
                            "id": sid,
                            "statusCode": mapped,
                            "locationLabel": detail,
                            "trackingNumber": body.tracking_number,
                            "carrierCode": carrier,
                        }),
                    );
                }
            }
        }
    }
    Json(result).into_response()
}

fn demo_track(carrier: &str, tracking_number: &str) -> serde_json::Value {
    json!({
        "provider": carrier,
        "carrier": carrier,
        "trackingNumber": tracking_number,
        "status": "not_configured",
        "statusDetail": "Demo track — set provider API keys for live data",
        "mappedStatusCode": "in_transit",
        "message": format!("Set credentials for {carrier} (FEDEX_CLIENT_ID/SECRET or DHL_API_KEY)"),
        "events": []
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RatesBody {
    provider: Option<String>,
    origin: Option<String>,
    destination: Option<String>,
    shipping_type: Option<String>,
    #[allow(dead_code)]
    enquiry_id: Option<String>,
}

async fn rates_search(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<RatesBody>,
) -> impl IntoResponse {
    if let Err(e) = require_staff(&state, &headers, &jar).await {
        return e.into_response();
    }
    let provider = body
        .provider
        .unwrap_or_else(|| "searates".into())
        .to_lowercase();
    let origin = body.origin.unwrap_or_else(|| "CNSHA".into());
    let dest = body.destination.unwrap_or_else(|| "USLAX".into());
    let shipping = body.shipping_type.unwrap_or_else(|| "FCL".into());

    if carrier_env_configured("searates") && provider == "searates" {
        // Live SeaRates GraphQL is env-gated; until full port, return configured placeholder.
        return Json(json!({
            "status": "ok",
            "cached": false,
            "message": "SeaRates key present — full GraphQL port pending; showing demo quotes",
            "quotes": sample_quotes(&origin, &dest, &shipping),
        }))
        .into_response();
    }

    Json(json!({
        "status": "ok",
        "cached": false,
        "message": "Demo rates (SEARATES_API_KEY not set)",
        "quotes": sample_quotes(&origin, &dest, &shipping),
    }))
    .into_response()
}

fn sample_quotes(origin: &str, dest: &str, shipping: &str) -> Vec<serde_json::Value> {
    vec![
        json!({
            "id": "demo-q1",
            "carrier": "Demo Line",
            "service": shipping,
            "origin": origin,
            "destination": dest,
            "transitDays": 18,
            "totalAmount": 1850.0,
            "currency": "USD",
            "provider": "searates"
        }),
        json!({
            "id": "demo-q2",
            "carrier": "Ocean Express",
            "service": shipping,
            "origin": origin,
            "destination": dest,
            "transitDays": 22,
            "totalAmount": 1620.0,
            "currency": "USD",
            "provider": "searates"
        }),
    ]
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VizionBody {
    shipment_id: Option<String>,
    container_id: Option<String>,
    bill_of_lading: Option<String>,
    carrier_scac: Option<String>,
}

async fn vizion_subscribe(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<VizionBody>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if let Some(ref sid) = body.shipment_id {
        let exists: Option<(String,)> =
            sqlx::query_as("SELECT id FROM shipments WHERE id = $1 AND tenant_id = $2")
                .bind(sid)
                .bind(&user.tenant_id)
                .fetch_optional(&state.db)
                .await
                .ok()
                .flatten();
        if exists.is_none() {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({"detail": "Shipment not found"})),
            )
                .into_response();
        }
    }
    let configured = carrier_env_configured("vizion");
    let fallback = body.shipment_id.clone().unwrap_or_else(|| "demo".into());
    let external_ref = format!(
        "vizion-demo-{}",
        body.container_id
            .as_deref()
            .or(body.bill_of_lading.as_deref())
            .unwrap_or(&fallback)
    );
    if let Some(ref sid) = body.shipment_id {
        let _ = sqlx::query(
            "UPDATE shipments SET vizion_reference_id = $3, external_provider = 'vizion' WHERE id = $1 AND tenant_id = $2",
        )
        .bind(sid)
        .bind(&user.tenant_id)
        .bind(&external_ref)
        .execute(&state.db)
        .await;
    }
    Json(json!({
        "subscription": { "externalRef": external_ref },
        "providerResult": {
            "status": if configured { "ok" } else { "not_configured" },
            "message": if configured {
                "Vizion subscribe recorded (live API subscribe pending full port)"
            } else {
                "Set VIZION_API_KEY for live ocean visibility"
            },
            "carrierScac": body.carrier_scac,
        }
    }))
    .into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PositionBody {
    shipment_id: Option<String>,
    provider: Option<String>,
}

async fn positions_refresh(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<PositionBody>,
) -> impl IntoResponse {
    if let Err(e) = require_staff(&state, &headers, &jar).await {
        return e.into_response();
    }
    Json(json!({
        "status": "not_configured",
        "shipmentId": body.shipment_id,
        "provider": body.provider.unwrap_or_else(|| "marinetraffic".into()),
        "message": "Set MARINETRAFFIC_API_KEY or AIRLABS_API_KEY for live positions"
    }))
    .into_response()
}

async fn cargoai_schedules(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(_body): Json<serde_json::Value>,
) -> impl IntoResponse {
    if let Err(e) = require_staff(&state, &headers, &jar).await {
        return e.into_response();
    }
    Json(json!({
        "schedules": [],
        "status": "not_configured",
        "message": "Set CARGOAI_API_KEY for live schedules"
    }))
    .into_response()
}

async fn cargoai_book(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(_body): Json<serde_json::Value>,
) -> impl IntoResponse {
    if let Err(e) = require_staff(&state, &headers, &jar).await {
        return e.into_response();
    }
    (
        StatusCode::NOT_IMPLEMENTED,
        Json(json!({"detail": "CargoAi book requires confirm + live credentials"})),
    )
        .into_response()
}

async fn vizion_webhook(
    State(_state): State<AppState>,
    headers: HeaderMap,
    body: bytes::Bytes,
) -> impl IntoResponse {
    let _ = headers.get("x-vizion-signature");
    let _ = body;
    Json(json!({"ok": true})).into_response()
}
