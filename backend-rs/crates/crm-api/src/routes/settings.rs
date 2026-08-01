use crate::routes::json_util::flatten_view;
use crate::routes::staff::{require_authenticated, require_staff};
use crate::state::AppState;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use serde::Deserialize;
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/settings/ui", get(get_ui_settings).put(put_ui_settings))
        .route(
            "/api/settings/branding",
            get(get_branding).put(put_branding),
        )
        .route(
            "/api/settings/appearance",
            get(get_appearance).put(put_appearance),
        )
        .route("/api/settings/brevo", get(get_brevo).put(put_brevo))
        .route("/api/settings/audit-events", get(list_audit_events))
}

const UI_SQL: &str = r#"
SELECT COALESCE(row_to_json(t), '{}'::json) FROM (
    SELECT
        sidebar_collapsed AS "sidebarCollapsed",
        dashboard_show_kpis AS "dashboardShowKpis",
        COALESCE(app_tour_enabled, true) AS "appTourEnabled",
        COALESCE(quick_enquiry_bot_enabled, true) AS "quickEnquiryBotEnabled",
        COALESCE(bulk_import_sync_limit, 50) AS "bulkImportSyncLimit",
        COALESCE(bulk_import_max_rows, 10000) AS "bulkImportMaxRows",
        COALESCE(bulk_import_worker_batch_size, 20) AS "bulkImportWorkerBatchSize",
        COALESCE(strict_compliance_validation, false) AS "strictComplianceValidation"
    FROM ui_settings WHERE tenant_id = $1
) t
"#;

pub(crate) const UI_SQL_PUB: &str = UI_SQL;

const APPEARANCE_SQL: &str = r#"
SELECT COALESCE(row_to_json(t), '{}'::json) FROM (
    SELECT
        COALESCE(theme_id, 'freightDesk') AS "themeId",
        COALESCE(color_mode, 'light') AS "colorMode",
        font_pair_id AS "fontPairId",
        COALESCE(density, 'comfortable') AS "density",
        COALESCE(animation_speed, 'normal') AS "animationSpeed",
        primary_override AS "primaryOverride"
    FROM appearance_settings WHERE tenant_id = $1
) t
"#;

pub(crate) const APPEARANCE_SQL_PUB: &str = APPEARANCE_SQL;

async fn load_json(db: &sqlx::PgPool, sql: &str, tid: &str) -> serde_json::Value {
    let v: Option<(serde_json::Value,)> = sqlx::query_as(sql)
        .bind(tid)
        .fetch_optional(db)
        .await
        .ok()
        .flatten();
    v.map(|(x,)| x).unwrap_or(json!({}))
}

#[utoipa::path(get, path = "/api/settings/ui", tag = "settings", responses((status = 200)))]
pub async fn get_ui_settings(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let mut v = load_json(&state.db, UI_SQL, &user.tenant_id).await;
    if v.as_object().map(|o| o.is_empty()).unwrap_or(true) {
        v = json!({
            "appTourEnabled": true,
            "quickEnquiryBotEnabled": true,
            "bulkImportSyncLimit": 50,
            "bulkImportMaxRows": 10000,
            "bulkImportWorkerBatchSize": 20,
            "strictComplianceValidation": false
        });
    }
    Json(v).into_response()
}

pub async fn put_ui_settings(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<serde_json::Value>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let _ = sqlx::query(
        "INSERT INTO ui_settings (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING",
    )
    .bind(&user.tenant_id)
    .execute(&state.db)
    .await;
    Json(body).into_response()
}

pub async fn get_branding(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    // Portal users read branding too — the portal shell renders tenant logo/name.
    let user = match require_authenticated(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    Json(
        load_json(
            &state.db,
            r#"SELECT COALESCE(row_to_json(t),'{}'::json) FROM (
                SELECT application_name AS "applicationName",
                       application_logo_url AS "applicationLogoUrl",
                       company_logo_url AS "companyLogoUrl",
                       favicon_url AS "faviconUrl",
                       document_header AS "documentHeader"
                FROM crm_branding_settings WHERE tenant_id = $1
            ) t"#,
            &user.tenant_id,
        )
        .await,
    )
    .into_response()
}

pub async fn put_branding(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<serde_json::Value>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let name = body
        .get("applicationName")
        .and_then(|v| v.as_str())
        .unwrap_or("Logistics CRM");
    let app_logo = body
        .get("applicationLogoUrl")
        .and_then(|v| v.as_str())
        .map(|s| s.trim())
        .filter(|s| !s.is_empty());
    let company_logo = body
        .get("companyLogoUrl")
        .and_then(|v| v.as_str())
        .map(|s| s.trim())
        .filter(|s| !s.is_empty());
    let header = body
        .get("documentHeader")
        .and_then(|v| v.as_str())
        .map(|s| s.trim())
        .filter(|s| !s.is_empty());
    let favicon = body
        .get("faviconUrl")
        .and_then(|v| v.as_str())
        .map(|s| s.trim())
        .filter(|s| !s.is_empty());
    let _ = sqlx::query(
        r#"
        INSERT INTO crm_branding_settings (
            tenant_id, application_name, application_logo_url, company_logo_url, favicon_url, document_header
        )
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (tenant_id) DO UPDATE SET
            application_name = EXCLUDED.application_name,
            application_logo_url = COALESCE(EXCLUDED.application_logo_url, crm_branding_settings.application_logo_url),
            company_logo_url = COALESCE(EXCLUDED.company_logo_url, crm_branding_settings.company_logo_url),
            favicon_url = COALESCE(EXCLUDED.favicon_url, crm_branding_settings.favicon_url),
            document_header = COALESCE(EXCLUDED.document_header, crm_branding_settings.document_header)
        "#,
    )
    .bind(&user.tenant_id)
    .bind(name)
    .bind(app_logo)
    .bind(company_logo)
    .bind(favicon)
    .bind(header)
    .execute(&state.db)
    .await;
    Json(body).into_response()
}

pub async fn get_appearance(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let mut v = load_json(&state.db, APPEARANCE_SQL, &user.tenant_id).await;
    if v.as_object().map(|o| o.is_empty()).unwrap_or(true) {
        v = json!({
            "themeId": "freightDesk",
            "colorMode": "light",
            "fontPairId": null,
            "density": "comfortable",
            "animationSpeed": "normal",
            "primaryOverride": null
        });
    }
    Json(v).into_response()
}

pub async fn put_appearance(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<serde_json::Value>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let _ = sqlx::query(
        "INSERT INTO appearance_settings (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING",
    )
    .bind(&user.tenant_id)
    .execute(&state.db)
    .await;
    let _ = StatusCode::OK;
    Json(body).into_response()
}

const BREVO_SQL: &str = r#"
SELECT COALESCE(row_to_json(t), '{}'::json) FROM (
    SELECT
        sender_email AS "senderEmail",
        sender_name AS "senderName",
        reply_to_email AS "replyToEmail",
        organization_name AS "organizationName",
        CASE WHEN api_key IS NOT NULL AND length(trim(api_key)) > 0 THEN true ELSE false END AS "apiKeySet",
        CASE WHEN api_key IS NOT NULL AND length(trim(api_key)) >= 4
             THEN '…' || right(trim(api_key), 4) ELSE '' END AS "apiKeyHint",
        '' AS "apiKey"
    FROM brevo_settings WHERE tenant_id = $1
) t
"#;

pub async fn get_brevo(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let mut v = load_json(&state.db, BREVO_SQL, &user.tenant_id).await;
    if v.as_object().map(|o| o.is_empty()).unwrap_or(true) {
        v = json!({
            "senderEmail": null,
            "senderName": null,
            "replyToEmail": null,
            "organizationName": null,
            "apiKeySet": false,
            "apiKeyHint": "",
            "apiKey": ""
        });
    }
    Json(v).into_response()
}

pub async fn put_brevo(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<serde_json::Value>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let sender_email = body.get("senderEmail").and_then(|v| v.as_str());
    let sender_name = body.get("senderName").and_then(|v| v.as_str());
    let reply_to = body.get("replyToEmail").and_then(|v| v.as_str());
    let org = body.get("organizationName").and_then(|v| v.as_str());
    let api_key = body
        .get("apiKey")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty());
    let _ = sqlx::query(
        r#"INSERT INTO brevo_settings (tenant_id, sender_email, sender_name, reply_to_email, organization_name, api_key)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (tenant_id) DO UPDATE SET
             sender_email = COALESCE(EXCLUDED.sender_email, brevo_settings.sender_email),
             sender_name = COALESCE(EXCLUDED.sender_name, brevo_settings.sender_name),
             reply_to_email = COALESCE(EXCLUDED.reply_to_email, brevo_settings.reply_to_email),
             organization_name = COALESCE(EXCLUDED.organization_name, brevo_settings.organization_name),
             api_key = COALESCE(EXCLUDED.api_key, brevo_settings.api_key),
             updated_at = NOW()"#,
    )
    .bind(&user.tenant_id)
    .bind(sender_email)
    .bind(sender_name)
    .bind(reply_to)
    .bind(org)
    .bind(api_key)
    .execute(&state.db)
    .await;
    let mut v = load_json(&state.db, BREVO_SQL, &user.tenant_id).await;
    if v.as_object().map(|o| o.is_empty()).unwrap_or(true) {
        v = body;
    }
    Json(v).into_response()
}

#[derive(Deserialize)]
pub struct AuditQuery {
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

pub async fn list_audit_events(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Query(q): Query<AuditQuery>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let limit = q.limit.unwrap_or(50).clamp(1, 200);
    let offset = q.offset.unwrap_or(0).max(0);
    let total: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::bigint FROM audit_events WHERE tenant_id = $1",
    )
    .bind(&user.tenant_id)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let rows: Vec<(
        String,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<serde_json::Value>,
        Option<chrono::DateTime<chrono::Utc>>,
    )> = sqlx::query_as(
        r#"SELECT id, action, actor_user_id, resource_type, resource_id, ip, request_id, metadata, created_at
           FROM audit_events
           WHERE tenant_id = $1
           ORDER BY created_at DESC NULLS LAST
           LIMIT $2 OFFSET $3"#,
    )
    .bind(&user.tenant_id)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    let items: Vec<_> = rows
        .into_iter()
        .map(
            |(id, action, actor, rtype, rid, ip, req, meta, created)| {
                json!({
                    "id": id,
                    "action": action,
                    "actorUserId": actor,
                    "resourceType": rtype,
                    "resourceId": rid,
                    "ip": ip,
                    "requestId": req,
                    "metadata": meta,
                    "createdAt": created,
                })
            },
        )
        .collect();
    Json(json!({
        "items": items,
        "total": total,
        "limit": limit,
        "offset": offset,
        "hasMore": offset + (items.len() as i64) < total,
        "nextCursor": null
    }))
    .into_response()
}

#[allow(dead_code)]
fn _flatten_template(id: &str, data: serde_json::Value) -> serde_json::Value {
    flatten_view(id, data)
}
