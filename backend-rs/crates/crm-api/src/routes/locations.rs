//! Tenant-scoped custom state/city overrides for location pickers.

use crate::routes::staff::require_staff;
use crate::state::AppState;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{delete, get};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use lcm_tenant::RequestTenant;
use serde::Deserialize;
use serde_json::json;
use uuid::Uuid;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/api/locations/overrides",
            get(list_overrides).post(create_override),
        )
        .route("/api/locations/overrides/{id}", delete(delete_override))
}

/// Tenant for location overrides. Regular users are always pinned to their own tenant
/// (caller-supplied Host / `X-Tenant-Slug` never widens scope — finding C2); only platform
/// admins may target a workspace by slug.
async fn scoped_tenant_id(
    state: &AppState,
    slug: &str,
    user: &lcm_auth::UserRow,
) -> Option<String> {
    if !user.is_platform_admin {
        return (!user.tenant_id.is_empty()).then(|| user.tenant_id.clone());
    }
    resolve_tenant_id(state, slug, &user.tenant_id).await
}

async fn resolve_tenant_id(state: &AppState, slug: &str, fallback: &str) -> Option<String> {
    if slug.is_empty() || slug == lcm_tenant::PLATFORM_SENTINEL {
        if fallback.is_empty() {
            return None;
        }
        return Some(fallback.to_string());
    }
    let row: Option<(String,)> =
        sqlx::query_as("SELECT id FROM tenants WHERE lower(slug) = lower($1) LIMIT 1")
            .bind(slug)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
    row.map(|(id,)| id).or_else(|| {
        if fallback.is_empty() {
            None
        } else {
            Some(fallback.to_string())
        }
    })
}

async fn list_overrides(
    State(state): State<AppState>,
    tenant: RequestTenant,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let Some(tid) = scoped_tenant_id(&state, &tenant.slug, &user).await else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "Tenant required"})),
        )
            .into_response();
    };
    let mut rls = match crate::routes::staff::tenant_tx(&state, &tid).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let rows: Vec<(String, String, String, String)> = sqlx::query_as(
        r#"
        SELECT id, kind, country_code, name
        FROM tenant_location_overrides
        WHERE tenant_id = $1
        ORDER BY kind, country_code, name
        "#,
    )
    .bind(&tid)
    .fetch_all(&mut *rls)
    .await
    .unwrap_or_default();

    let mut states: serde_json::Map<String, serde_json::Value> = serde_json::Map::new();
    let mut cities: serde_json::Map<String, serde_json::Value> = serde_json::Map::new();
    let mut items = Vec::new();
    for (id, kind, cc, name) in rows {
        items.push(json!({"id": id, "kind": kind, "countryCode": cc, "name": name}));
        if kind == "state" {
            let entry = states.entry(cc.clone()).or_insert_with(|| json!([]));
            if let Some(arr) = entry.as_array_mut() {
                arr.push(json!({"code": format!("S{}", &id[id.len().saturating_sub(4)..]), "name": name, "id": id}));
            }
        } else if kind == "city" {
            let entry = cities.entry(cc.clone()).or_insert_with(|| json!([]));
            if let Some(arr) = entry.as_array_mut() {
                arr.push(json!(name));
            }
        }
    }
    Json(json!({
        "items": items,
        "states": states,
        "cities": cities,
    }))
    .into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateBody {
    kind: String,
    country_code: String,
    name: String,
}

async fn create_override(
    State(state): State<AppState>,
    tenant: RequestTenant,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<CreateBody>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let Some(tid) = scoped_tenant_id(&state, &tenant.slug, &user).await else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "Tenant required"})),
        )
            .into_response();
    };
    let kind = body.kind.trim().to_lowercase();
    if kind != "state" && kind != "city" {
        return (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({"detail": "kind must be state or city"})),
        )
            .into_response();
    }
    let cc = body.country_code.trim().to_uppercase();
    let name = body.name.trim().to_string();
    if cc.is_empty() || name.is_empty() {
        return (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({"detail": "countryCode and name are required"})),
        )
            .into_response();
    }
    let id = format!("loc_{}", Uuid::new_v4().simple());
    let existing: Option<(String,)> = sqlx::query_as(
        r#"
        SELECT id FROM tenant_location_overrides
        WHERE tenant_id = $1 AND kind = $2 AND country_code = $3 AND lower(name) = lower($4)
        LIMIT 1
        "#,
    )
    .bind(&tid)
    .bind(&kind)
    .bind(&cc)
    .bind(&name)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    if existing.is_some() {
        return (
            StatusCode::CONFLICT,
            Json(json!({"detail": "Already exists", "ok": false})),
        )
            .into_response();
    }
    let res = sqlx::query(
        r#"
        INSERT INTO tenant_location_overrides (id, tenant_id, kind, country_code, name)
        VALUES ($1, $2, $3, $4, $5)
        "#,
    )
    .bind(&id)
    .bind(&tid)
    .bind(&kind)
    .bind(&cc)
    .bind(&name)
    .execute(&state.db)
    .await;

    match res {
        Ok(_) => Json(json!({
            "ok": true,
            "id": id,
            "kind": kind,
            "countryCode": cc,
            "name": name,
        }))
        .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": format!("db: {e}")})),
        )
            .into_response(),
    }
}

async fn delete_override(
    State(state): State<AppState>,
    tenant: RequestTenant,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let Some(tid) = scoped_tenant_id(&state, &tenant.slug, &user).await else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "Tenant required"})),
        )
            .into_response();
    };
    let mut rls = match crate::routes::staff::tenant_tx(&state, &tid).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let _ = sqlx::query("DELETE FROM tenant_location_overrides WHERE id = $1 AND tenant_id = $2")
        .bind(&id)
        .bind(&tid)
        .execute(&mut *rls)
        .await;
    if let Err(e) = rls.commit().await {
        return crate::routes::staff::rls_error(&e).into_response();
    }
    Json(json!({"ok": true})).into_response()
}
