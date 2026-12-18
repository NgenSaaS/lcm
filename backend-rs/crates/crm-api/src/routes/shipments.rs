use crate::routes::staff::require_staff;
use crate::state::AppState;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use serde::Deserialize;
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/shipments", get(list_shipments).post(create_shipment))
        .route(
            "/api/shipments/{id}",
            get(get_shipment)
                .put(update_shipment)
                .patch(update_shipment),
        )
}

#[derive(Deserialize)]
pub struct ListQuery {
    pub limit: Option<i64>,
}
#[derive(Deserialize)]
pub struct Body {
    pub status: Option<String>,
    #[serde(alias = "statusCode")]
    pub status_code: Option<String>,
    #[serde(alias = "clientId")]
    pub client_id: Option<String>,
    #[serde(alias = "trackingPublicId")]
    pub tracking_public_id: Option<String>,
    #[serde(alias = "locationLabel")]
    pub location_label: Option<String>,
}

fn status_label(code: &str) -> &str {
    match code {
        "delivered" => "Delivered",
        "delayed" => "Delayed",
        "in_transit" => "In transit",
        "to_be_picked_up" => "To be picked up",
        _ => code,
    }
}

#[utoipa::path(get, path = "/api/shipments", tag = "shipments", responses((status = 200)))]
pub async fn list_shipments(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Query(q): Query<ListQuery>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let limit = q.limit.unwrap_or(50).clamp(1, 200);
    // Prefer status_code column; fall back gracefully if query fails.
    let mut rls = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let rows = sqlx::query_as::<
        _,
        (
            String,
            Option<String>,
            Option<String>,
            Option<String>,
            Option<String>,
            Option<String>,
            Option<String>,
            Option<String>,
            Option<String>,
        ),
    >(
        r#"SELECT s.id, s.tracking_public_id, s.client_id, s.invoice_id,
                  s.status_code, s.location_label, s.service_type_code,
                  COALESCE(c.company_name, c.client_name),
                  inv.invoice_id
           FROM shipments s
           LEFT JOIN clients c ON c.id = s.client_id AND c.tenant_id = s.tenant_id
           LEFT JOIN invoices inv ON inv.id = s.invoice_id AND inv.tenant_id = s.tenant_id
           WHERE s.tenant_id = $1
           ORDER BY s.created_at DESC NULLS LAST
           LIMIT $2"#,
    )
    .bind(&user.tenant_id)
    .bind(limit)
    .fetch_all(&mut *rls)
    .await
    .unwrap_or_default();

    let items: Vec<_> = rows
        .into_iter()
        .map(
            |(
                id,
                tracking,
                client_id,
                invoice_id,
                status_code,
                location,
                service,
                client_name,
                invoice_number,
            )| {
                let code = status_code.unwrap_or_else(|| "to_be_picked_up".into());
                json!({
                    "id": id,
                    "trackingPublicId": tracking,
                    "clientId": client_id,
                    "invoiceId": invoice_id,
                    "statusCode": code,
                    "statusLabel": status_label(&code),
                    "locationLabel": location,
                    "serviceType": service,
                    "clientName": client_name,
                    "invoiceNumber": invoice_number,
                })
            },
        )
        .collect();
    Json(json!({"items": items, "hasMore": false})).into_response()
}

pub async fn get_shipment(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let mut rls = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let row = sqlx::query_as::<
        _,
        (
            String,
            Option<String>,
            Option<String>,
            Option<String>,
            Option<String>,
            Option<String>,
            Option<String>,
            Option<String>,
        ),
    >(
        r#"SELECT s.id, s.tracking_public_id, s.client_id, s.invoice_id,
                  s.status_code, s.location_label, s.service_type_code,
                  COALESCE(c.company_name, c.client_name)
           FROM shipments s
           LEFT JOIN clients c ON c.id = s.client_id AND c.tenant_id = s.tenant_id
           WHERE s.id = $1 AND s.tenant_id = $2"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&mut *rls)
    .await
    .ok()
    .flatten();
    match row {
        Some((
            id,
            tracking,
            client_id,
            invoice_id,
            status_code,
            location,
            service,
            client_name,
        )) => {
            let code = status_code.unwrap_or_else(|| "to_be_picked_up".into());
            Json(json!({
                "id": id,
                "trackingPublicId": tracking,
                "clientId": client_id,
                "invoiceId": invoice_id,
                "statusCode": code,
                "statusLabel": status_label(&code),
                "locationLabel": location,
                "serviceType": service,
                "clientName": client_name,
            }))
            .into_response()
        }
        None => (StatusCode::NOT_FOUND, Json(json!({"detail":"Not found"}))).into_response(),
    }
}

pub async fn create_shipment(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<Body>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let id = format!("s_{}", uuid::Uuid::new_v4().simple());
    let status = body
        .status_code
        .or(body.status)
        .unwrap_or_else(|| "to_be_picked_up".into());
    let mut tx = match state.db.begin().await {
        Ok(t) => t,
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail": e.to_string()})),
            )
                .into_response();
        }
    };
    if let Err(e) = lcm_db::apply_rls_session(&mut tx, &user.tenant_id).await {
        return crate::routes::staff::rls_error(&e).into_response();
    }
    let res = sqlx::query(
        r#"INSERT INTO shipments (id, tenant_id, client_id, tracking_public_id, status_code, location_label, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,NOW())"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&body.client_id)
    .bind(&body.tracking_public_id)
    .bind(&status)
    .bind(&body.location_label)
    .execute(&mut *tx)
    .await;
    match res {
        Ok(_) => {
            let _ = tx.commit().await;
            (
                StatusCode::CREATED,
                Json(json!({
                    "id": id,
                    "trackingPublicId": body.tracking_public_id,
                    "statusCode": status,
                    "statusLabel": status_label(&status),
                    "clientId": body.client_id,
                    "locationLabel": body.location_label,
                })),
            )
                .into_response()
        }
        Err(e) => {
            let _ = tx.rollback().await;
            (
                StatusCode::BAD_REQUEST,
                Json(json!({"detail": e.to_string()})),
            )
                .into_response()
        }
    }
}

pub async fn update_shipment(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<Body>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let status = body.status_code.or(body.status);
    let mut rls = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let n = sqlx::query(
        r#"UPDATE shipments SET
             status_code = COALESCE($3, status_code),
             tracking_public_id = COALESCE($4, tracking_public_id),
             location_label = COALESCE($5, location_label)
           WHERE id = $1 AND tenant_id = $2"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&status)
    .bind(&body.tracking_public_id)
    .bind(&body.location_label)
    .execute(&mut *rls)
    .await
    .map(|r| r.rows_affected())
    .unwrap_or(0);
    if let Err(e) = rls.commit().await {
        return crate::routes::staff::rls_error(&e).into_response();
    }
    if n == 0 {
        return (StatusCode::NOT_FOUND, Json(json!({"detail":"Not found"}))).into_response();
    }
    Json(json!({"id": id, "ok": true})).into_response()
}
