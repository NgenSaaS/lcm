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
        .route("/api/invoices", get(list_invoices).post(create_invoice))
        .route(
            "/api/invoices/{id}",
            get(get_invoice).put(update_invoice).delete(delete_invoice),
        )
        .route(
            "/api/invoices/{id}/documents/{kind}",
            get(download_document),
        )
}

#[derive(Deserialize)]
pub struct ListQuery {
    pub limit: Option<i64>,
}

fn jstr(v: &Value, key: &str) -> Option<String> {
    v.get(key)
        .and_then(|x| x.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn jnum(v: &Value, key: &str) -> Option<f64> {
    v.get(key).and_then(|x| {
        x.as_f64()
            .or_else(|| x.as_i64().map(|i| i as f64))
            .or_else(|| x.as_str().and_then(|s| s.parse().ok()))
    })
}

async fn fetch_invoice_json(state: &AppState, tenant_id: &str, id: &str) -> Option<Value> {
    let mut rls = crate::routes::staff::tenant_tx(state, tenant_id)
        .await
        .ok()?;
    let row = sqlx::query_as::<_, (String, Value, Option<String>)>(
        r#"SELECT i.id, i.data, COALESCE(c.company_name, c.client_name)
           FROM v_invoices i
           LEFT JOIN clients c ON c.id = (i.data->>'clientId') AND c.tenant_id = $2
           WHERE i.id = $1 AND i.id IN (SELECT id FROM invoices WHERE tenant_id = $2)"#,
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

async fn persist_invoice_items(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    invoice_id: &str,
    body: &Value,
) -> Result<(), sqlx::Error> {
    let Some(items) = body.get("items").and_then(|v| v.as_array()) else {
        return Ok(());
    };
    sqlx::query("DELETE FROM invoice_items WHERE invoice_id = $1")
        .bind(invoice_id)
        .execute(&mut **tx)
        .await?;
    for (i, it) in items.iter().enumerate() {
        let iid = jstr(it, "id").unwrap_or_else(|| format!("ii_{}", uuid::Uuid::new_v4().simple()));
        let name = jstr(it, "name").unwrap_or_else(|| format!("Item {}", i + 1));
        let qty = jnum(it, "quantity").unwrap_or(1.0);
        let price = jnum(it, "price").unwrap_or(0.0);
        let tax = jnum(it, "taxPercent").unwrap_or(0.0);
        sqlx::query(
            r#"INSERT INTO invoice_items (
                id, tenant_id, invoice_id, position, name, quantity, price, tax_percent
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)"#,
        )
        .bind(&iid)
        .bind(tenant_id)
        .bind(invoice_id)
        .bind(i as i32)
        .bind(&name)
        .bind(qty)
        .bind(price)
        .bind(tax)
        .execute(&mut **tx)
        .await?;
    }
    Ok(())
}

#[utoipa::path(get, path = "/api/invoices", tag = "invoices", responses((status = 200)))]
pub async fn list_invoices(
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
        r#"SELECT i.id, i.data, COALESCE(c.company_name, c.client_name)
           FROM v_invoices i
           LEFT JOIN clients c ON c.id = (i.data->>'clientId') AND c.tenant_id = $1
           WHERE i.id IN (SELECT id FROM invoices WHERE tenant_id = $1)
           ORDER BY i.id DESC LIMIT $2"#,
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
    Json(json!({"items": items})).into_response()
}

pub async fn get_invoice(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    match fetch_invoice_json(&state, &user.tenant_id, &id).await {
        Some(item) => Json(item).into_response(),
        None => (StatusCode::NOT_FOUND, Json(json!({"detail":"Not found"}))).into_response(),
    }
}

pub async fn create_invoice(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let id = jstr(&body, "id").unwrap_or_else(|| format!("i_{}", uuid::Uuid::new_v4().simple()));
    let client_id = jstr(&body, "clientId");
    let invoice_display = jstr(&body, "invoiceId");
    let quote_id = jstr(&body, "quoteId");
    let billing = jstr(&body, "billingAddress");
    let currency = jstr(&body, "currency").unwrap_or_else(|| "USD".into());
    let payment_status = jstr(&body, "paymentStatus").unwrap_or_else(|| "Pending".into());
    let payment_method = jstr(&body, "paymentMethod");
    let due_date = jstr(&body, "dueDate");
    let total = jnum(&body, "totalAmount").unwrap_or(0.0);
    let paid = jnum(&body, "paidAmount").unwrap_or(0.0);
    let due = jnum(&body, "dueAmount").unwrap_or_else(|| (total - paid).max(0.0));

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

    // The server numbers new invoices unless a number was typed in.
    let invoice_display = match invoice_display.filter(|v| !v.trim().is_empty()) {
        Some(v) => Some(v),
        None => match lcm_enquiry::numbering::next_code(
            &mut tx,
            &user.tenant_id,
            lcm_enquiry::numbering::DocKind::Invoice,
        )
        .await
        {
            Ok(code) => Some(code),
            Err(e) => {
                let _ = tx.rollback().await;
                tracing::error!(error = %e, "invoice number");
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(json!({"detail": "Could not assign an invoice number."})),
                )
                    .into_response();
            }
        },
    };

    let res = sqlx::query(
        r#"INSERT INTO invoices (
            id, tenant_id, client_id, invoice_id, quote_id_text, billing_address,
            total_amount, paid_amount, due_amount, payment_status_code, payment_method,
            currency_code, due_date, created_at, updated_at
        ) VALUES (
            $1, $2, $3, $4, $5, $6,
            $7, $8, $9, $10, $11,
            $12, $13, NOW(), NOW()
        )"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&client_id)
    .bind(&invoice_display)
    .bind(&quote_id)
    .bind(&billing)
    .bind(total)
    .bind(paid)
    .bind(due)
    .bind(&payment_status)
    .bind(&payment_method)
    .bind(&currency)
    .bind(&due_date)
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
    if let Err(e) = persist_invoice_items(&mut tx, &user.tenant_id, &id, &body).await {
        let _ = tx.rollback().await;
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }
    if let Err(e) = tx.commit().await {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }

    match fetch_invoice_json(&state, &user.tenant_id, &id).await {
        Some(item) => (StatusCode::CREATED, Json(item)).into_response(),
        None => (
            StatusCode::CREATED,
            Json(json!({
                "id": id,
                "clientId": client_id,
                "invoiceId": invoice_display,
                "quoteId": quote_id,
                "totalAmount": total,
                "paymentStatus": payment_status,
            })),
        )
            .into_response(),
    }
}

pub async fn update_invoice(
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

    let n = sqlx::query(
        r#"UPDATE invoices SET
            client_id = COALESCE($3, client_id),
            invoice_id = COALESCE($4, invoice_id),
            quote_id_text = COALESCE($5, quote_id_text),
            billing_address = COALESCE($6, billing_address),
            total_amount = COALESCE($7, total_amount),
            paid_amount = COALESCE($8, paid_amount),
            due_amount = COALESCE($9, due_amount),
            payment_status_code = COALESCE($10, payment_status_code),
            payment_method = COALESCE($11, payment_method),
            currency_code = COALESCE($12, currency_code),
            due_date = COALESCE($13, due_date),
            updated_at = NOW()
           WHERE id = $1 AND tenant_id = $2"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(jstr(&body, "clientId"))
    .bind(jstr(&body, "invoiceId"))
    .bind(jstr(&body, "quoteId"))
    .bind(jstr(&body, "billingAddress"))
    .bind(jnum(&body, "totalAmount"))
    .bind(jnum(&body, "paidAmount"))
    .bind(jnum(&body, "dueAmount"))
    .bind(jstr(&body, "paymentStatus"))
    .bind(jstr(&body, "paymentMethod"))
    .bind(jstr(&body, "currency"))
    .bind(jstr(&body, "dueDate"))
    .execute(&mut *tx)
    .await
    .map(|r| r.rows_affected())
    .unwrap_or(0);

    if n == 0 {
        let _ = tx.rollback().await;
        return (StatusCode::NOT_FOUND, Json(json!({"detail":"Not found"}))).into_response();
    }

    if body.get("items").is_some() {
        if let Err(e) = persist_invoice_items(&mut tx, &user.tenant_id, &id, &body).await {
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

    match fetch_invoice_json(&state, &user.tenant_id, &id).await {
        Some(item) => Json(item).into_response(),
        None => Json(json!({"id": id, "ok": true})).into_response(),
    }
}

pub async fn delete_invoice(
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
        "invoice",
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
        "Not found",
        "This invoice is still in use and cannot be deleted.",
    )
}

#[derive(Deserialize)]
pub struct DocQuery {
    pub format: Option<String>,
    pub variant: Option<String>,
}

pub async fn download_document(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path((id, kind)): Path<(String, String)>,
    Query(q): Query<DocQuery>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let scoped =
        sqlx::query_scalar::<_, String>("SELECT id FROM invoices WHERE id = $1 AND tenant_id = $2")
            .bind(&id)
            .bind(&user.tenant_id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
    if scoped.is_none() {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail":"Invoice not found"})),
        )
            .into_response();
    }
    let doc_kind = match lcm_documents::parse_doc_kind(&kind) {
        Ok(k) => k,
        Err(e) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({"detail": e.to_string()})),
            )
                .into_response();
        }
    };
    let format = lcm_documents::DocFormat::parse(q.format.as_deref());
    match lcm_documents::render_document(
        &state.db,
        &id,
        &user.tenant_id,
        doc_kind,
        format,
        q.variant.as_deref(),
    )
    .await
    {
        Ok((bytes, filename, content_type)) => (
            StatusCode::OK,
            [
                (axum::http::header::CONTENT_TYPE, content_type),
                (
                    axum::http::header::CONTENT_DISPOSITION,
                    &format!("attachment; filename=\"{filename}\""),
                ),
            ],
            bytes,
        )
            .into_response(),
        Err(e) => {
            let msg = e.to_string();
            let code = if msg.contains("not found") {
                StatusCode::NOT_FOUND
            } else if msg.contains("WeasyPrint") {
                StatusCode::BAD_GATEWAY
            } else {
                StatusCode::INTERNAL_SERVER_ERROR
            };
            (code, Json(json!({"detail": msg}))).into_response()
        }
    }
}
