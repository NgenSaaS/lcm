use crate::routes::enquiry_persist::{persist_cargo_lines, persist_enquiry_columns};
use crate::routes::json_util::{flatten_view, with_field};
use crate::routes::staff::require_staff;
use crate::state::AppState;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
pub(crate) use lcm_enquiry::{persist_line_items, persist_pricing_by_user};
use serde::Deserialize;
use serde_json::{json, Value};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/enquiries", get(list_enquiries).post(create_enquiry))
        .route(
            "/api/enquiries/{id}",
            get(get_enquiry).put(update_enquiry).delete(delete_enquiry),
        )
}

#[derive(Deserialize)]
pub struct ListQuery {
    pub limit: Option<i64>,
}

fn jstr(v: &Value, key: &str) -> Option<String> {
    crate::routes::enquiry_persist::jstr(v, key).filter(|s| !s.is_empty())
}

pub(crate) async fn fetch_enquiry_json(
    state: &AppState,
    tenant_id: &str,
    id: &str,
) -> Option<Value> {
    let mut rls = crate::routes::staff::tenant_tx(state, tenant_id)
        .await
        .ok()?;
    let row = sqlx::query_as::<_, (String, Value, Option<String>)>(
        r#"SELECT e.id, e.data, COALESCE(c.company_name, c.client_name)
           FROM v_enquiries e
           LEFT JOIN clients c ON c.id = (e.data->>'clientId') AND c.tenant_id = $2
           WHERE e.id = $1 AND e.id IN (SELECT id FROM enquiries WHERE tenant_id = $2)"#,
    )
    .bind(id)
    .bind(tenant_id)
    .fetch_optional(&mut *rls)
    .await
    .ok()
    .flatten()?;
    let (id, data, client_name) = row;
    let mut item = flatten_view(&id, data);
    if let Some(n) = client_name {
        item = with_field(item, "clientName", json!(n));
    }
    Some(item)
}

#[utoipa::path(get, path = "/api/enquiries", tag = "enquiries", responses((status = 200)))]
pub async fn list_enquiries(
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
    let mut rls = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let rows = sqlx::query_as::<_, (String, Value, Option<String>)>(
        r#"SELECT e.id, e.data,
                  COALESCE(c.company_name, c.client_name) AS client_name
           FROM v_enquiries e
           LEFT JOIN clients c ON c.id = (e.data->>'clientId') AND c.tenant_id = $1
           WHERE e.id IN (SELECT id FROM enquiries WHERE tenant_id = $1)
           ORDER BY e.id DESC LIMIT $2"#,
    )
    .bind(&user.tenant_id)
    .bind(limit)
    .fetch_all(&mut *rls)
    .await
    .unwrap_or_default();
    let items: Vec<_> = rows
        .into_iter()
        .map(|(id, data, client_name)| {
            let mut item = flatten_view(&id, data);
            if let Some(n) = client_name {
                item = with_field(item, "clientName", json!(n));
            }
            item
        })
        .collect();
    Json(json!({"items": items, "hasMore": false})).into_response()
}

pub async fn get_enquiry(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    match fetch_enquiry_json(&state, &user.tenant_id, &id).await {
        Some(item) => Json(item).into_response(),
        None => (
            StatusCode::NOT_FOUND,
            Json(json!({"detail":"Enquiry not found"})),
        )
            .into_response(),
    }
}

pub async fn create_enquiry(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let client_id = jstr(&body, "clientId");
    let enquiry_display = jstr(&body, "enquiryId");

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
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }

    let id = match lcm_enquiry::create_enquiry(&mut tx, &user.tenant_id, &body).await {
        Ok(id) => id,
        Err(e) => {
            let _ = tx.rollback().await;
            tracing::warn!(error = %format!("{e:#}"), "create enquiry rejected");
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({"detail": "Enquiry could not be saved — check the submitted fields"})),
            )
                .into_response();
        }
    };

    if let Err(e) = tx.commit().await {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }

    match fetch_enquiry_json(&state, &user.tenant_id, &id).await {
        Some(item) => (StatusCode::CREATED, Json(item)).into_response(),
        None => (
            StatusCode::CREATED,
            Json(json!({"id": id, "clientId": client_id, "enquiryId": enquiry_display})),
        )
            .into_response(),
    }
}

pub async fn update_enquiry(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };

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

    let commodity = jstr(&body, "commodityDescription").or_else(|| jstr(&body, "description"));
    let n = sqlx::query(
        r#"UPDATE enquiries SET
            client_id = COALESCE($3, client_id),
            enquiry_id = COALESCE($4, enquiry_id),
            commodity_description = COALESCE($5, commodity_description),
            service_type_code = COALESCE($6, service_type_code),
            shipment_type_code = COALESCE($7, shipment_type_code),
            status_code = COALESCE($8, status_code),
            updated_at = NOW()
           WHERE id = $1 AND tenant_id = $2"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(jstr(&body, "clientId"))
    .bind(jstr(&body, "enquiryId"))
    .bind(&commodity)
    .bind(jstr(&body, "serviceType"))
    .bind(jstr(&body, "shipmentType"))
    .bind(jstr(&body, "status"))
    .execute(&mut *tx)
    .await
    .map(|r| r.rows_affected())
    .unwrap_or(0);
    if n == 0 {
        let _ = tx.rollback().await;
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail":"Enquiry not found"})),
        )
            .into_response();
    }

    if let Err(e) = persist_enquiry_columns(&mut tx, &user.tenant_id, &id, &body).await {
        let _ = tx.rollback().await;
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }

    if body.get("cargoLines").is_some() {
        if let Err(e) = persist_cargo_lines(&mut tx, &user.tenant_id, &id, &body).await {
            let _ = tx.rollback().await;
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({"detail": e.to_string()})),
            )
                .into_response();
        }
    }

    // Full replace of children when lineItems present; pricing-only updates are common.
    if body.get("lineItems").is_some() {
        let _ = sqlx::query(
            r#"DELETE FROM enquiry_line_item_pricing_users
               WHERE line_item_id IN (SELECT id FROM enquiry_line_items WHERE enquiry_id = $1)"#,
        )
        .bind(&id)
        .execute(&mut *tx)
        .await;
        let _ = sqlx::query("DELETE FROM enquiry_line_items WHERE enquiry_id = $1")
            .bind(&id)
            .execute(&mut *tx)
            .await;
        let _ = sqlx::query("DELETE FROM enquiry_service_tags WHERE enquiry_id = $1")
            .bind(&id)
            .execute(&mut *tx)
            .await;
        if let Err(e) = persist_line_items(&mut tx, &user.tenant_id, &id, &body).await {
            let _ = tx.rollback().await;
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({"detail": e.to_string()})),
            )
                .into_response();
        }
    }

    if let Some(pbu) = body.get("pricingByUser") {
        if let Err(e) = persist_pricing_by_user(&mut tx, &user.tenant_id, &id, pbu).await {
            let _ = tx.rollback().await;
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({"detail": e.to_string()})),
            )
                .into_response();
        }
    }

    if let Err(e) = tx.commit().await {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }

    match fetch_enquiry_json(&state, &user.tenant_id, &id).await {
        Some(item) => Json(item).into_response(),
        None => Json(json!({"id": id, "ok": true})).into_response(),
    }
}

pub async fn delete_enquiry(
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
    // Same delete as before, plus a snapshot so it can be undone (recently_deleted.rs).
    let result = crate::routes::recently_deleted::delete_with_undo(
        &mut rls,
        "enquiry",
        &user.tenant_id,
        &user.id,
        &id,
    )
    .await;
    if matches!(
        result,
        Ok(crate::routes::recently_deleted::Deleted::Done(_))
    ) {
        if let Err(e) = rls.commit().await {
            return crate::routes::staff::rls_error(&e).into_response();
        }
    }
    crate::routes::recently_deleted::deleted_response(
        result,
        "Enquiry not found",
        "This enquiry is still in use and cannot be deleted.",
    )
}
