use crate::routes::json_util::{flatten_view, with_field};
use crate::routes::staff::require_staff;
use crate::state::AppState;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{Postgres, Transaction};

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/api/quotations",
            get(list_quotations).post(create_quotation),
        )
        .route(
            "/api/quotations/{id}",
            get(get_quotation)
                .put(update_quotation)
                .delete(delete_quotation),
        )
        .route("/api/public/quotations/{id}/respond", post(public_respond))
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

async fn fetch_quotation_json(state: &AppState, tenant_id: &str, id: &str) -> Option<Value> {
    let mut rls = crate::routes::staff::tenant_tx(state, tenant_id)
        .await
        .ok()?;
    let row = sqlx::query_as::<_, (String, Value, Option<String>)>(
        r#"SELECT q.id, q.data, COALESCE(c.company_name, c.client_name)
           FROM v_quotations q
           LEFT JOIN clients c ON c.id = (q.data->>'clientId') AND c.tenant_id = $2
           WHERE q.id = $1 AND q.id IN (SELECT id FROM quotations WHERE tenant_id = $2)"#,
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

async fn persist_quote_items(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    quotation_id: &str,
    body: &Value,
) -> Result<(), sqlx::Error> {
    let Some(items) = body.get("items").and_then(|v| v.as_array()) else {
        return Ok(());
    };
    let _ = sqlx::query("DELETE FROM quotation_items WHERE quotation_id = $1")
        .bind(quotation_id)
        .execute(&mut **tx)
        .await;
    for (i, it) in items.iter().enumerate() {
        let iid = jstr(it, "id").unwrap_or_else(|| format!("qi_{}", uuid::Uuid::new_v4().simple()));
        let name = jstr(it, "name").unwrap_or_else(|| format!("Item {}", i + 1));
        let qty = it.get("quantity").and_then(|v| v.as_f64()).unwrap_or(1.0);
        let price = it.get("price").and_then(|v| v.as_f64()).unwrap_or(0.0);
        let tax = it.get("taxPercent").and_then(|v| v.as_f64()).unwrap_or(0.0);
        sqlx::query(
            r#"INSERT INTO quotation_items (
                id, tenant_id, quotation_id, position, name, quantity, price, tax_percent
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)"#,
        )
        .bind(&iid)
        .bind(tenant_id)
        .bind(quotation_id)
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

#[utoipa::path(get, path = "/api/quotations", tag = "quotations", responses((status = 200)))]
pub async fn list_quotations(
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
        r#"SELECT q.id, q.data, COALESCE(c.company_name, c.client_name)
           FROM v_quotations q
           LEFT JOIN clients c ON c.id = (q.data->>'clientId') AND c.tenant_id = $1
           WHERE q.id IN (SELECT id FROM quotations WHERE tenant_id = $1)
           ORDER BY q.id DESC LIMIT $2"#,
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

pub async fn get_quotation(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    match fetch_quotation_json(&state, &user.tenant_id, &id).await {
        Some(item) => Json(item).into_response(),
        None => (StatusCode::NOT_FOUND, Json(json!({"detail":"Not found"}))).into_response(),
    }
}

pub async fn create_quotation(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let id = jstr(&body, "id").unwrap_or_else(|| format!("q_{}", uuid::Uuid::new_v4().simple()));
    let client_id = jstr(&body, "clientId");
    let enquiry_id = jstr(&body, "enquiryId");
    let quote_id = jstr(&body, "quoteId");
    let status = jstr(&body, "status").unwrap_or_else(|| "Draft".into());
    let currency = jstr(&body, "currency").unwrap_or_else(|| "USD".into());
    let token = if status.eq_ignore_ascii_case("Sent") {
        Some(uuid::Uuid::new_v4().simple().to_string() + &uuid::Uuid::new_v4().simple().to_string())
    } else {
        None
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

    // The server numbers new quotations unless a number was typed in.
    let quote_id = match quote_id.filter(|v| !v.trim().is_empty()) {
        Some(v) => Some(v),
        None => match lcm_enquiry::numbering::next_code(
            &mut tx,
            &user.tenant_id,
            lcm_enquiry::numbering::DocKind::Quotation,
        )
        .await
        {
            Ok(code) => Some(code),
            Err(e) => {
                let _ = tx.rollback().await;
                tracing::error!(error = %e, "quotation number");
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(json!({"detail": "Could not assign a quotation number."})),
                )
                    .into_response();
            }
        },
    };

    let res = sqlx::query(
        r#"INSERT INTO quotations (
            id, tenant_id, client_id, enquiry_id, quote_id, status_code, currency_code,
            client_response_token, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&client_id)
    .bind(&enquiry_id)
    .bind(&quote_id)
    .bind(&status)
    .bind(&currency)
    .bind(&token)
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
    if let Err(e) = persist_quote_items(&mut tx, &user.tenant_id, &id, &body).await {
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

    match fetch_quotation_json(&state, &user.tenant_id, &id).await {
        Some(mut item) => {
            if let Some(t) = token {
                if let Some(obj) = item.as_object_mut() {
                    obj.insert("clientResponseToken".into(), json!(t));
                }
            }
            (StatusCode::CREATED, Json(item)).into_response()
        }
        None => (
            StatusCode::CREATED,
            Json(json!({
                "id": id,
                "clientId": client_id,
                "quoteId": quote_id,
                "status": status,
                "clientResponseToken": token,
            })),
        )
            .into_response(),
    }
}

pub async fn update_quotation(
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
    let status = jstr(&body, "status");
    let becoming_sent = status
        .as_deref()
        .map(|s| s.eq_ignore_ascii_case("Sent"))
        .unwrap_or(false);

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

    // Issue a respond token when moving to Sent if none exists yet.
    let new_token = if becoming_sent {
        let existing: Option<Option<String>> = sqlx::query_scalar(
            "SELECT client_response_token FROM quotations WHERE id = $1 AND tenant_id = $2",
        )
        .bind(&id)
        .bind(&user.tenant_id)
        .fetch_optional(&mut *tx)
        .await
        .ok()
        .flatten();
        let needs = match existing {
            Some(Some(t)) if !t.is_empty() => false,
            Some(_) => true,
            None => true,
        };
        if needs {
            Some(
                uuid::Uuid::new_v4().simple().to_string()
                    + &uuid::Uuid::new_v4().simple().to_string(),
            )
        } else {
            None
        }
    } else {
        None
    };

    let n = sqlx::query(
        r#"UPDATE quotations SET
            client_id = COALESCE($3, client_id),
            enquiry_id = COALESCE($4, enquiry_id),
            quote_id = COALESCE($5, quote_id),
            status_code = COALESCE($6, status_code),
            currency_code = COALESCE($7, currency_code),
            client_response_token = COALESCE($8, client_response_token),
            updated_at = NOW()
           WHERE id = $1 AND tenant_id = $2"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(jstr(&body, "clientId"))
    .bind(jstr(&body, "enquiryId"))
    .bind(jstr(&body, "quoteId"))
    .bind(&status)
    .bind(jstr(&body, "currency"))
    .bind(&new_token)
    .execute(&mut *tx)
    .await
    .map(|r| r.rows_affected())
    .unwrap_or(0);
    if n == 0 {
        let _ = tx.rollback().await;
        return (StatusCode::NOT_FOUND, Json(json!({"detail":"Not found"}))).into_response();
    }
    if body.get("items").is_some() {
        if let Err(e) = persist_quote_items(&mut tx, &user.tenant_id, &id, &body).await {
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
    match fetch_quotation_json(&state, &user.tenant_id, &id).await {
        Some(mut item) => {
            if let Some(t) = new_token {
                if let Some(obj) = item.as_object_mut() {
                    obj.insert("clientResponseToken".into(), json!(t));
                }
            }
            Json(item).into_response()
        }
        None => {
            Json(json!({"id": id, "ok": true, "clientResponseToken": new_token})).into_response()
        }
    }
}

pub async fn delete_quotation(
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
        "quotation",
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
        "This quotation is still in use and cannot be deleted.",
    )
}

#[derive(Deserialize)]
pub struct PublicRespondBody {
    pub action: Option<String>,
    pub token: Option<String>,
}

/// Public accept/reject — SPA posts `{ action }` with token in query or body.
pub async fn public_respond(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(q): Query<PublicRespondBody>,
    Json(body): Json<Value>,
) -> impl IntoResponse {
    let action = body
        .get("action")
        .and_then(|v| v.as_str())
        .or(q.action.as_deref())
        .unwrap_or("")
        .to_ascii_lowercase();
    let token = body
        .get("token")
        .and_then(|v| v.as_str())
        .or(q.token.as_deref())
        .unwrap_or("");
    if action != "accept" && action != "reject" {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "action must be accept or reject"})),
        )
            .into_response();
    }
    if token.len() < 16 {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({"detail": "Invalid token"})),
        )
            .into_response();
    }

    let row: Option<(String, Option<String>, Option<String>)> = sqlx::query_as(
        r#"SELECT id, status_code, client_response_token FROM quotations WHERE id = $1"#,
    )
    .bind(&id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    let Some((qid, status, stored_token)) = row else {
        return (StatusCode::NOT_FOUND, Json(json!({"detail": "Not found"}))).into_response();
    };
    let Some(stored) = stored_token.filter(|t| !t.is_empty()) else {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({"detail": "Invalid token"})),
        )
            .into_response();
    };
    if !crate::middleware_layer::constant_time_eq(&stored, token) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({"detail": "Invalid token"})),
        )
            .into_response();
    }
    if let Some(st) = status.as_deref() {
        if st.eq_ignore_ascii_case("Accepted") || st.eq_ignore_ascii_case("Rejected") {
            return (
                StatusCode::CONFLICT,
                Json(json!({"detail": "Already responded"})),
            )
                .into_response();
        }
    }

    let new_status = if action == "accept" {
        "Accepted"
    } else {
        "Rejected"
    };
    let res = sqlx::query(
        r#"UPDATE quotations SET status_code = $2, client_response_token = NULL,
               client_responded_at = NOW(), client_response_action = $3, updated_at = NOW()
           WHERE id = $1"#,
    )
    .bind(&qid)
    .bind(new_status)
    .bind(&action)
    .execute(&state.db)
    .await;

    if let Err(e) = res {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }
    Json(json!({"ok": true, "status": new_status})).into_response()
}
