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
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/quotations", get(list_quotations).post(create_quotation))
        .route(
            "/api/quotations/{id}",
            get(get_quotation).put(update_quotation).delete(delete_quotation),
        )
}

#[derive(Deserialize)]
pub struct ListQuery {
    pub limit: Option<i64>,
}
#[derive(Deserialize)]
pub struct Body {
    pub data: Option<serde_json::Value>,
    #[serde(alias = "clientId")]
    pub client_id: Option<String>,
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
    let rows = sqlx::query_as::<_, (String, serde_json::Value, Option<String>)>(
        r#"SELECT q.id, q.data, COALESCE(c.company_name, c.client_name)
           FROM v_quotations q
           LEFT JOIN clients c ON c.id = (q.data->>'clientId')
           WHERE q.id IN (SELECT id FROM quotations WHERE tenant_id = $1)
           ORDER BY q.id DESC LIMIT $2"#,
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
    let row = sqlx::query_as::<_, (String, serde_json::Value, Option<String>)>(
        r#"SELECT q.id, q.data, COALESCE(c.company_name, c.client_name)
           FROM v_quotations q
           LEFT JOIN clients c ON c.id = (q.data->>'clientId')
           WHERE q.id = $1 AND q.id IN (SELECT id FROM quotations WHERE tenant_id = $2)"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    match row {
        Some((id, data, client_name)) => {
            let mut item = flatten_view(&id, data);
            if let Some(n) = client_name {
                item = with_field(item, "clientName", json!(n));
            }
            Json(item).into_response()
        }
        None => (StatusCode::NOT_FOUND, Json(json!({"detail":"Not found"}))).into_response(),
    }
}

pub async fn create_quotation(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<Body>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let id = format!("q_{}", uuid::Uuid::new_v4().simple());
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
    let res = sqlx::query(
        "INSERT INTO quotations (id, tenant_id, client_id, created_at) VALUES ($1, $2, $3, NOW())",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&body.client_id)
    .execute(&mut *tx)
    .await;
    match res {
        Ok(_) => {
            let _ = tx.commit().await;
            (
                StatusCode::CREATED,
                Json(flatten_view(
                    &id,
                    body.data.unwrap_or_else(|| json!({"clientId": body.client_id})),
                )),
            )
                .into_response()
        }
        Err(e) => {
            let _ = tx.rollback().await;
            (StatusCode::BAD_REQUEST, Json(json!({"detail": e.to_string()}))).into_response()
        }
    }
}

pub async fn update_quotation(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(_body): Json<Body>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let n = sqlx::query("UPDATE quotations SET updated_at = NOW() WHERE id = $1 AND tenant_id = $2")
        .bind(&id)
        .bind(&user.tenant_id)
        .execute(&state.db)
        .await
        .map(|r| r.rows_affected())
        .unwrap_or(0);
    if n == 0 {
        return (StatusCode::NOT_FOUND, Json(json!({"detail":"Not found"}))).into_response();
    }
    Json(json!({"id": id, "ok": true})).into_response()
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
    let n = sqlx::query("DELETE FROM quotations WHERE id = $1 AND tenant_id = $2")
        .bind(&id)
        .bind(&user.tenant_id)
        .execute(&state.db)
        .await
        .map(|r| r.rows_affected())
        .unwrap_or(0);
    if n == 0 {
        return (StatusCode::NOT_FOUND, Json(json!({"detail":"Not found"}))).into_response();
    }
    StatusCode::NO_CONTENT.into_response()
}
