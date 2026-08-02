use crate::state::AppState;
use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use lcm_tenant::RequestTenant;
use serde::Deserialize;
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/public/branding", get(public_branding))
        .route("/api/public/tenants/resolve", get(resolve_tenant))
        .route(
            "/api/public/demo-requests",
            post(crate::routes::platform::create_public_demo_request),
        )
        .route(
            "/api/public/demo-requests/json",
            post(crate::routes::platform::create_public_demo_request_json),
        )
        .route(
            "/api/public/audit-requests",
            post(crate::routes::platform::create_public_demo_request_json),
        )
}

#[utoipa::path(get, path = "/api/public/branding", tag = "public")]
pub async fn public_branding(
    State(state): State<AppState>,
    tenant: RequestTenant,
) -> impl IntoResponse {
    let tid: Option<(String,)> =
        sqlx::query_as("SELECT id FROM tenants WHERE lower(slug) = lower($1) LIMIT 1")
            .bind(&tenant.slug)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
    let Some((tenant_id,)) = tid else {
        return Json(json!({})).into_response();
    };
    let row: Option<(serde_json::Value,)> = sqlx::query_as(
        r#"SELECT COALESCE(row_to_json(t), '{}'::json) FROM (
            SELECT application_name AS "applicationName",
                   application_logo_url AS "applicationLogoUrl",
                   company_logo_url AS "companyLogoUrl",
                   favicon_url AS "faviconUrl",
                   document_header AS "documentHeader"
            FROM crm_branding_settings WHERE tenant_id = $1
        ) t"#,
    )
    .bind(&tenant_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    Json(row.map(|(v,)| v).unwrap_or(json!({}))).into_response()
}

#[derive(Deserialize)]
pub struct ResolveQuery {
    pub slug: String,
}

pub async fn resolve_tenant(
    State(state): State<AppState>,
    Query(q): Query<ResolveQuery>,
) -> impl IntoResponse {
    let slug = q.slug.trim().to_lowercase();
    let row: Option<(String, String, Option<String>)> = sqlx::query_as(
        "SELECT id, slug, name FROM tenants WHERE lower(slug) = $1 AND COALESCE(status,'active') <> 'suspended' LIMIT 1",
    )
    .bind(&slug)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    let Some((id, slug, name)) = row else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail": "Workspace not found"})),
        )
            .into_response();
    };
    let branding: Option<(Option<String>, Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT application_name, application_logo_url, favicon_url FROM crm_branding_settings WHERE tenant_id = $1",
    )
    .bind(&id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    let (app_name, logo, favicon) = branding.unwrap_or((None, None, None));
    Json(json!({
        "slug": slug,
        "name": name,
        "status": "active",
        "applicationName": app_name.or(name),
        "applicationLogoUrl": logo,
        "faviconUrl": favicon,
    }))
    .into_response()
}
