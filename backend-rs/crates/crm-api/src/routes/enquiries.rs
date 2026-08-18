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
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{Postgres, Transaction};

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
    let row = sqlx::query_as::<_, (String, Value, Option<String>)>(
        r#"SELECT e.id, e.data, COALESCE(c.company_name, c.client_name)
           FROM v_enquiries e
           LEFT JOIN clients c ON c.id = (e.data->>'clientId')
           WHERE e.id = $1 AND e.id IN (SELECT id FROM enquiries WHERE tenant_id = $2)"#,
    )
    .bind(id)
    .bind(tenant_id)
    .fetch_optional(&state.db)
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

pub(crate) async fn persist_line_items(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    enquiry_id: &str,
    body: &Value,
) -> Result<(), sqlx::Error> {
    let Some(items) = body.get("lineItems").and_then(|v| v.as_array()) else {
        return Ok(());
    };
    for (i, li) in items.iter().enumerate() {
        let lid =
            jstr(li, "id").unwrap_or_else(|| format!("eli_{}", uuid::Uuid::new_v4().simple()));
        let desc = jstr(li, "description").unwrap_or_else(|| format!("Line {}", i + 1));
        let qty = li
            .get("quantity")
            .and_then(|v| v.as_i64().or_else(|| v.as_f64().map(|f| f as i64)))
            .unwrap_or(1)
            .max(1) as i32;
        sqlx::query(
            r#"INSERT INTO enquiry_line_items (id, tenant_id, enquiry_id, position, description, quantity)
               VALUES ($1, $2, $3, $4, $5, $6)
               ON CONFLICT (id) DO UPDATE SET
                 description = EXCLUDED.description,
                 quantity = EXCLUDED.quantity,
                 position = EXCLUDED.position"#,
        )
        .bind(&lid)
        .bind(tenant_id)
        .bind(enquiry_id)
        .bind(i as i32)
        .bind(&desc)
        .bind(qty)
        .execute(&mut **tx)
        .await?;

        let assignees = li
            .get("assignedPricingUserIds")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        for uid_v in assignees {
            let Some(uid) = uid_v.as_str().map(str::trim).filter(|s| !s.is_empty()) else {
                continue;
            };
            sqlx::query(
                r#"INSERT INTO enquiry_line_item_pricing_users (line_item_id, user_id, tenant_id)
                   VALUES ($1, $2, $3) ON CONFLICT DO NOTHING"#,
            )
            .bind(&lid)
            .bind(uid)
            .bind(tenant_id)
            .execute(&mut **tx)
            .await?;
            sqlx::query(
                r#"INSERT INTO enquiry_pricing_users (enquiry_id, user_id, tenant_id)
                   VALUES ($1, $2, $3) ON CONFLICT DO NOTHING"#,
            )
            .bind(enquiry_id)
            .bind(uid)
            .bind(tenant_id)
            .execute(&mut **tx)
            .await?;
        }
    }

    if let Some(tags) = body.get("additionalServiceTags").and_then(|v| v.as_array()) {
        for t in tags {
            let Some(tag) = t.as_str().map(str::trim).filter(|s| !s.is_empty()) else {
                continue;
            };
            let _ = sqlx::query(
                r#"INSERT INTO enquiry_service_tags (tenant_id, enquiry_id, tag)
                   VALUES ($1, $2, $3) ON CONFLICT (enquiry_id, tag) DO NOTHING"#,
            )
            .bind(tenant_id)
            .bind(enquiry_id)
            .bind(&tag[..tag.len().min(128)])
            .execute(&mut **tx)
            .await;
        }
    }

    if let Some(uids) = body
        .get("assignedPricingUserIds")
        .and_then(|v| v.as_array())
    {
        for uid_v in uids {
            let Some(uid) = uid_v.as_str().map(str::trim).filter(|s| !s.is_empty()) else {
                continue;
            };
            sqlx::query(
                r#"INSERT INTO enquiry_pricing_users (enquiry_id, user_id, tenant_id)
                   VALUES ($1, $2, $3) ON CONFLICT DO NOTHING"#,
            )
            .bind(enquiry_id)
            .bind(uid)
            .bind(tenant_id)
            .execute(&mut **tx)
            .await?;
        }
    }
    Ok(())
}

async fn persist_pricing_by_user(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    enquiry_id: &str,
    pricing_by_user: &Value,
) -> Result<(), sqlx::Error> {
    let Some(by_user) = pricing_by_user.as_object() else {
        return Ok(());
    };
    for (user_id, by_line) in by_user {
        let Some(lines) = by_line.as_object() else {
            continue;
        };
        sqlx::query(
            "DELETE FROM enquiry_pricing_quotes WHERE enquiry_id = $1 AND user_id = $2 AND tenant_id = $3",
        )
        .bind(enquiry_id)
        .bind(user_id)
        .bind(tenant_id)
        .execute(&mut **tx)
        .await?;

        for (line_id, quotes) in lines {
            let Some(arr) = quotes.as_array() else {
                continue;
            };
            for (pos, q) in arr.iter().enumerate() {
                let qid = jstr(q, "id")
                    .unwrap_or_else(|| format!("epq_{}", uuid::Uuid::new_v4().simple()));
                let label = jstr(q, "label").unwrap_or_default();
                let amount = q
                    .get("amount")
                    .and_then(|v| v.as_f64())
                    .or_else(|| jstr(q, "amount").and_then(|s| s.parse().ok()))
                    .unwrap_or(0.0);
                let currency = jstr(q, "currency").unwrap_or_else(|| "USD".into());
                sqlx::query(
                    r#"INSERT INTO enquiry_pricing_quotes (
                        id, tenant_id, enquiry_id, line_item_id, user_id, position, label, amount, currency_code
                    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)"#,
                )
                .bind(&qid)
                .bind(tenant_id)
                .bind(enquiry_id)
                .bind(line_id)
                .bind(user_id)
                .bind(pos as i32)
                .bind(&label)
                .bind(amount)
                .bind(&currency)
                .execute(&mut **tx)
                .await?;
            }
        }
        sqlx::query(
            r#"INSERT INTO enquiry_pricing_users (enquiry_id, user_id, tenant_id)
               VALUES ($1, $2, $3) ON CONFLICT DO NOTHING"#,
        )
        .bind(enquiry_id)
        .bind(user_id)
        .bind(tenant_id)
        .execute(&mut **tx)
        .await?;
    }
    Ok(())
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
    let rows = sqlx::query_as::<_, (String, Value, Option<String>)>(
        r#"SELECT e.id, e.data,
                  COALESCE(c.company_name, c.client_name) AS client_name
           FROM v_enquiries e
           LEFT JOIN clients c ON c.id = (e.data->>'clientId')
           WHERE e.id IN (SELECT id FROM enquiries WHERE tenant_id = $1)
           ORDER BY e.id DESC LIMIT $2"#,
    )
    .bind(&user.tenant_id)
    .bind(limit)
    .fetch_all(&state.db)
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
    let id = jstr(&body, "id").unwrap_or_else(|| format!("e_{}", uuid::Uuid::new_v4().simple()));
    let client_id = jstr(&body, "clientId");
    let enquiry_display = jstr(&body, "enquiryId");
    let commodity = jstr(&body, "commodityDescription").or_else(|| jstr(&body, "description"));
    let service_type = jstr(&body, "serviceType");
    let shipment_type = jstr(&body, "shipmentType");
    let status = jstr(&body, "status").unwrap_or_else(|| "New".into());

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

    let res = sqlx::query(
        r#"INSERT INTO enquiries (
            id, tenant_id, client_id, enquiry_id, commodity_description,
            service_type_code, shipment_type_code, status_code, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&client_id)
    .bind(&enquiry_display)
    .bind(&commodity)
    .bind(&service_type)
    .bind(&shipment_type)
    .bind(&status)
    .execute(&mut *tx)
    .await;

    if let Err(e) = res {
        let _ = tx.rollback().await;
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": e.to_string()})),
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

    if let Err(e) = persist_cargo_lines(&mut tx, &user.tenant_id, &id, &body).await {
        let _ = tx.rollback().await;
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }

    if let Err(e) = persist_line_items(&mut tx, &user.tenant_id, &id, &body).await {
        let _ = tx.rollback().await;
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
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
    let _ = lcm_db::apply_rls_session(&mut tx, &user.tenant_id).await;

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
    let n = sqlx::query("DELETE FROM enquiries WHERE id = $1 AND tenant_id = $2")
        .bind(&id)
        .bind(&user.tenant_id)
        .execute(&state.db)
        .await
        .map(|r| r.rows_affected())
        .unwrap_or(0);
    if n == 0 {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail":"Enquiry not found"})),
        )
            .into_response();
    }
    StatusCode::NO_CONTENT.into_response()
}
