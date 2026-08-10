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
        .route("/api/public/contact", post(create_public_contact))
}

#[utoipa::path(get, path = "/api/public/branding", tag = "public")]
pub async fn public_branding(
    State(state): State<AppState>,
    tenant: RequestTenant,
) -> impl IntoResponse {
    // Apex / platform host has no platform branding store yet — empty payload
    // lets the marketing SPA keep its shipped theme.
    if tenant.platform_mode {
        return Json(json!({})).into_response();
    }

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
    let branding: Option<(serde_json::Value,)> = sqlx::query_as(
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
    let appearance: Option<(serde_json::Value,)> = sqlx::query_as(
        r#"SELECT COALESCE(row_to_json(t), '{}'::json) FROM (
            SELECT
                COALESCE(theme_id, 'freightDesk') AS "themeId",
                COALESCE(color_mode, 'light') AS "colorMode",
                font_pair_id AS "fontPairId",
                COALESCE(density, 'comfortable') AS "density",
                COALESCE(animation_speed, 'normal') AS "animationSpeed",
                primary_override AS "primaryOverride"
            FROM appearance_settings WHERE tenant_id = $1
        ) t"#,
    )
    .bind(&tenant_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    let mut out = branding.map(|(v,)| v).unwrap_or(json!({}));
    if let Some(obj) = out.as_object_mut() {
        if let Some((app,)) = appearance {
            if app.as_object().map(|o| !o.is_empty()).unwrap_or(false) {
                obj.insert("appearance".into(), app);
            }
        }
    }
    Json(out).into_response()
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

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContactBody {
    pub company_name: String,
    pub contact_name: String,
    pub contact_email: String,
    pub phone: Option<String>,
    pub message: String,
}

/// Public contact form — stored for manual platform follow-up.
pub async fn create_public_contact(
    State(state): State<AppState>,
    Json(body): Json<ContactBody>,
) -> impl IntoResponse {
    let company_name = body.company_name.trim().to_string();
    let contact_name = body.contact_name.trim().to_string();
    let contact_email = body.contact_email.trim().to_lowercase();
    let phone = body
        .phone
        .as_ref()
        .map(|p| p.trim().to_string())
        .filter(|p| !p.is_empty());
    let message = body.message.trim().to_string();

    if company_name.is_empty()
        || contact_name.is_empty()
        || contact_email.is_empty()
        || message.is_empty()
    {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail":"companyName, contactName, contactEmail, and message are required"})),
        )
            .into_response();
    }
    if !contact_email.contains('@') || contact_email.len() > 320 {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail":"Invalid email"})),
        )
            .into_response();
    }
    if company_name.len() > 255 || contact_name.len() > 255 || message.len() > 8000 {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail":"Field too long"})),
        )
            .into_response();
    }
    if phone.as_ref().is_some_and(|p| p.len() > 64) {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail":"Phone too long"})),
        )
            .into_response();
    }

    let id = format!("ci_{}", &uuid::Uuid::new_v4().simple().to_string()[..12]);
    let res = sqlx::query(
        r#"INSERT INTO contact_inquiries (
             id, company_name, contact_name, contact_email, phone, message, status, created_at
           ) VALUES ($1,$2,$3,$4,$5,$6,'pending',NOW())"#,
    )
    .bind(&id)
    .bind(&company_name)
    .bind(&contact_name)
    .bind(&contact_email)
    .bind(&phone)
    .bind(&message)
    .execute(&state.db)
    .await;

    if let Err(e) = res {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": format!("Could not save inquiry: {e}")})),
        )
            .into_response();
    }

    Json(json!({ "ok": true, "id": id })).into_response()
}
