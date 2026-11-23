use crate::routes::json_util::flatten_view;
use crate::routes::settings::{APPEARANCE_SQL_PUB as APPEARANCE_SQL, UI_SQL_PUB as UI_SQL};
use crate::routes::staff::{count_table, require_staff, user_out};
use crate::state::AppState;
use axum::extract::State;
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new().route("/api/app/shell", get(get_shell))
}

#[utoipa::path(get, path = "/api/app/shell", tag = "app", responses((status = 200)))]
pub async fn get_shell(
    State(state): State<AppState>,
    headers: HeaderMap,
    jar: CookieJar,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let tid = user.tenant_id.clone();

    let staff: Vec<lcm_auth::UserRow> = sqlx::query_as(
        r#"
        SELECT id, COALESCE(tenant_id, '') AS tenant_id, email, name, role, hashed_password,
               COALESCE(is_super_user,false) AS is_super_user,
               COALESCE(is_platform_admin,false) AS is_platform_admin,
               client_id, COALESCE(must_change_password,false) AS must_change_password
        FROM users
        WHERE tenant_id = $1 AND role <> 'client_portal'
        ORDER BY email
        "#,
    )
    .bind(&tid)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let users: Vec<_> = staff.iter().map(user_out).collect();

    let brevo = row_json(
        &state.db,
        "SELECT row_to_json(t) FROM (SELECT sender_email AS \"senderEmail\", sender_name AS \"senderName\", reply_to_email AS \"replyToEmail\", organization_name AS \"organizationName\", false AS \"apiKeySet\", '' AS \"apiKeyHint\", '' AS \"apiKey\" FROM brevo_settings WHERE tenant_id = $1) t",
        &tid,
    )
    .await;

    let mut ui = row_json(&state.db, UI_SQL, &tid).await;
    if ui.as_object().map(|o| o.is_empty()).unwrap_or(true) {
        ui = json!({
            "appTourEnabled": true,
            "quickEnquiryBotEnabled": true,
            "bulkImportSyncLimit": 50,
            "bulkImportMaxRows": 10000,
            "bulkImportWorkerBatchSize": 20,
            "strictComplianceValidation": false
        });
    }

    let branding = row_json(
        &state.db,
        r#"SELECT COALESCE(row_to_json(t), '{}'::json) FROM (
            SELECT application_name AS "applicationName",
                   application_logo_url AS "applicationLogoUrl",
                   favicon_url AS "faviconUrl",
                   document_header AS "documentHeader"
            FROM crm_branding_settings WHERE tenant_id = $1
        ) t"#,
        &tid,
    )
    .await;

    let mut appearance = row_json(&state.db, APPEARANCE_SQL, &tid).await;
    if appearance.as_object().map(|o| o.is_empty()).unwrap_or(true) {
        appearance = json!({
            "themeId": "harbour",
            "colorMode": "dark",
            "fontPairId": null,
            "density": "comfortable",
            "animationSpeed": "normal",
            "primaryOverride": null
        });
    }

    let templates: Vec<(String, serde_json::Value)> = sqlx::query_as(
        "SELECT id, data FROM v_email_templates WHERE id IN (SELECT id FROM email_templates WHERE tenant_id = $1) ORDER BY id",
    )
    .bind(&tid)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let email_templates: Vec<_> = templates
        .into_iter()
        .map(|(id, data)| flatten_view(&id, data))
        .collect();

    Json(json!({
        "user": user_out(&user),
        "users": users,
        "brevoSettings": brevo,
        "uiSettings": ui,
        "appBranding": branding,
        "appearance": appearance,
        "emailTemplates": email_templates,
        "counts": {
            "clients": count_table(&state.db, "clients", &tid).await,
            "enquiries": count_table(&state.db, "enquiries", &tid).await,
            "quotations": count_table(&state.db, "quotations", &tid).await,
            "invoices": count_table(&state.db, "invoices", &tid).await,
            "shipments": count_table(&state.db, "shipments", &tid).await,
        },
        "listPageSize": 50,
        "modules": {
            "clients": true,
            "enquiries": true,
            "quotations": true,
            "invoices": true,
            "shipments": true,
            "reports": true,
            "client_portal": module_enabled(&state.db, &tid, "client_portal").await,
            "bulk_import": module_enabled(&state.db, &tid, "bulk_import").await,
            "accounting": module_enabled(&state.db, &tid, "accounting_sync").await
                || module_enabled(&state.db, &tid, "accounting").await,
            "customs": module_enabled(&state.db, &tid, "customs").await,
            "compliance": module_enabled(&state.db, &tid, "compliance").await,
            "carrier_intel": module_enabled(&state.db, &tid, "carrier_intel").await
        }
    }))
    .into_response()
}

async fn row_json(db: &sqlx::PgPool, sql: &str, tenant_id: &str) -> serde_json::Value {
    let v: Option<(serde_json::Value,)> = sqlx::query_as(sql)
        .bind(tenant_id)
        .fetch_optional(db)
        .await
        .ok()
        .flatten();
    v.map(|(x,)| x).unwrap_or(json!({}))
}

async fn module_enabled(db: &sqlx::PgPool, tenant_id: &str, code: &str) -> bool {
    if crate::routes::json_util::is_platform_workspace(db, tenant_id).await {
        return true;
    }
    let enabled: Option<bool> = sqlx::query_scalar(
        "SELECT enabled FROM tenant_modules WHERE tenant_id = $1 AND module_code = $2",
    )
    .bind(tenant_id)
    .bind(code)
    .fetch_optional(db)
    .await
    .ok()
    .flatten();
    match code {
        "bulk_import" | "accounting_sync" | "accounting" => enabled.unwrap_or(true),
        "client_portal" => enabled.unwrap_or(true),
        _ => enabled.unwrap_or(false),
    }
}
