use crate::provision::{
    is_valid_tenant_slug, provision_tenant, slugify_company, tenant_login_url, unrestrict_rls,
    ProvisionInput,
};
use crate::state::AppState;
use axum::extract::{Multipart, Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, patch, post};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::PathBuf;
use uuid::Uuid;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/api/platform/tenants",
            get(list_tenants).post(create_tenant),
        )
        .route("/api/platform/modules", get(module_catalog))
        .route(
            "/api/platform/workspace",
            get(get_platform_workspace).post(create_platform_workspace),
        )
        .route(
            "/api/platform/workspace/join",
            post(join_platform_workspace),
        )
        .route(
            "/api/platform/tenants/{id}/modules",
            get(list_modules).put(put_modules),
        )
        .route(
            "/api/platform/tenants/{id}/admins",
            get(list_admins).post(add_admin),
        )
        .route("/api/platform/demo-requests", get(list_demo_requests))
        .route(
            "/api/platform/demo-requests/{id}/approve",
            post(approve_demo_request),
        )
        .route(
            "/api/platform/demo-requests/{id}/reject",
            post(reject_demo_request),
        )
        .route(
            "/api/platform/demo-requests/{id}/proposal",
            get(download_proposal),
        )
        // Aliases for existing SPA (audit-requests = demo requests)
        .route("/api/platform/audit-requests", get(list_demo_requests))
        .route(
            "/api/platform/audit-requests/{id}/approve",
            post(approve_demo_request),
        )
        .route(
            "/api/platform/audit-requests/{id}/reject",
            post(reject_demo_request),
        )
        .route(
            "/api/platform/contact-inquiries",
            get(list_contact_inquiries),
        )
        .route(
            "/api/platform/contact-inquiries/{id}",
            patch(patch_contact_inquiry),
        )
}

#[allow(clippy::result_large_err)] // axum Response Err is intentionally large
async fn require_platform_admin(
    state: &AppState,
    jar: &CookieJar,
    headers: &HeaderMap,
) -> Result<String, axum::response::Response> {
    // Shared check: access tokens only, revoked tokens refused, user must exist (an MFA-pending
    // or refresh token must never open the platform console).
    let user = crate::routes::staff::require_authenticated(state, headers, jar)
        .await
        .map_err(|e| e.into_response())?;
    let admin: Option<(bool,)> =
        sqlx::query_as("SELECT COALESCE(is_platform_admin,false) FROM users WHERE id = $1")
            .bind(&user.id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
    if !(user.is_platform_admin && admin.map(|(v,)| v).unwrap_or(false)) {
        return Err((
            StatusCode::FORBIDDEN,
            Json(json!({"detail":"Platform admin required"})),
        )
            .into_response());
    }
    Ok(user.id)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateTenantBody {
    slug: String,
    name: String,
    admin_email: String,
    #[serde(default)]
    admin_name: String,
    #[serde(default)]
    admin_password: Option<String>,
    #[serde(default)]
    plan: Option<String>,
    #[serde(default = "default_mode")]
    mode: String,
    #[serde(default)]
    trial_days: Option<i64>,
}

fn default_mode() -> String {
    "production".into()
}

async fn create_tenant(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<CreateTenantBody>,
) -> impl IntoResponse {
    if let Err(e) = require_platform_admin(&state, &jar, &headers).await {
        return e;
    }
    match provision_tenant(
        &state.db,
        ProvisionInput {
            slug: &body.slug,
            name: &body.name,
            admin_email: &body.admin_email,
            admin_name: &body.admin_name,
            admin_password: body.admin_password.as_deref(),
            plan: body.plan.as_deref(),
            mode: &body.mode,
            created_via: "platform",
            trial_days: body.trial_days,
        },
    )
    .await
    {
        Ok(p) => Json(json!({
            "tenant": {
                "id": p.tenant_id,
                "slug": p.slug,
                "name": p.name,
                "mode": p.mode,
                "status": "active",
                "plan": p.plan_code,
                "expiresAt": p.expires_at,
                "trialEndsAt": p.expires_at,
            },
            "adminEmail": p.admin_email,
            "adminPassword": p.admin_password,
            "loginUrl": tenant_login_url(&p.slug),
        }))
        .into_response(),
        Err(err) => {
            let msg = err.to_string();
            let status = if msg.contains("already exists") || msg.contains("Invalid") {
                StatusCode::CONFLICT
            } else {
                StatusCode::INTERNAL_SERVER_ERROR
            };
            (status, Json(json!({"detail": msg}))).into_response()
        }
    }
}

// ── Platform workspace (the platform's own CRM workspace) ───────────────────────────────────

async fn platform_workspace_json(state: &AppState) -> serde_json::Value {
    let Some(id) = crate::routes::platform_admin::management_tenant_id(&state.db).await else {
        return json!({ "workspace": null });
    };
    let row: Option<(String, Option<String>)> =
        sqlx::query_as("SELECT slug, name FROM tenants WHERE id = $1")
            .bind(&id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
    match row {
        Some((slug, name)) => json!({
            "workspace": {
                "id": id, "slug": slug, "name": name, "loginUrl": tenant_login_url(&slug),
            }
        }),
        None => json!({ "workspace": null, "misconfiguredId": id }),
    }
}

async fn get_platform_workspace(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let actor_id = match require_platform_admin(&state, &jar, &headers).await {
        Ok(id) => id,
        Err(e) => return e,
    };
    let mut v = platform_workspace_json(&state).await;
    let mine: Option<Option<String>> =
        sqlx::query_scalar("SELECT tenant_id FROM users WHERE id = $1")
            .bind(&actor_id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
    let in_ws = match (&v["workspace"]["id"], mine.flatten()) {
        (Value::String(w), Some(t)) => *w == t,
        _ => false,
    };
    v["youAreMember"] = json!(in_ws);
    Json(v).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PlatformWorkspaceBody {
    slug: String,
    #[serde(default)]
    name: String,
}

/// Create the platform's own workspace. The calling platform admin becomes its first admin
/// (super admin, set by the provisioner) under the same e-mail, and every module is on there.
/// There is only ever one: a second call is refused.
async fn create_platform_workspace(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<PlatformWorkspaceBody>,
) -> impl IntoResponse {
    let actor_id = match require_platform_admin(&state, &jar, &headers).await {
        Ok(id) => id,
        Err(e) => return e,
    };
    if crate::routes::platform_admin::management_tenant_id(&state.db)
        .await
        .is_some()
    {
        return (
            StatusCode::CONFLICT,
            Json(json!({"detail": "The platform workspace already exists"})),
        )
            .into_response();
    }
    let actor: Option<(String, Option<String>, Option<String>)> =
        sqlx::query_as("SELECT email, name, tenant_id FROM users WHERE id = $1")
            .bind(&actor_id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
    let Some((email, actor_name, actor_tenant)) = actor else {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({"detail":"Platform admin required"})),
        )
            .into_response();
    };
    let slug = body.slug.trim().to_lowercase();
    if let Some(msg) = crate::routes::signup::slug_problem(&slug) {
        return (StatusCode::BAD_REQUEST, Json(json!({"detail": msg}))).into_response();
    }
    let name = if body.name.trim().is_empty() {
        "Platform workspace".to_string()
    } else {
        body.name.trim().to_string()
    };
    let p = match provision_tenant(
        &state.db,
        ProvisionInput {
            slug: &slug,
            name: &name,
            admin_email: &email,
            admin_name: actor_name.as_deref().unwrap_or(""),
            admin_password: None,
            plan: Some("business"),
            mode: "production",
            created_via: "platform",
            trial_days: None,
        },
    )
    .await
    {
        Ok(p) => p,
        Err(err) => {
            let msg = err.to_string();
            let status = if msg.contains("already exists") || msg.contains("Invalid") {
                StatusCode::CONFLICT
            } else {
                StatusCode::INTERNAL_SERVER_ERROR
            };
            return (status, Json(json!({"detail": msg}))).into_response();
        }
    };
    // Mark it, and store every module switch as on so the console shows the real state.
    let mut tx = match state.db.begin().await {
        Ok(t) => t,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail":"db"})),
            )
                .into_response()
        }
    };
    let _ = unrestrict_rls(&mut tx).await;
    if let Err(e) = sqlx::query("UPDATE tenants SET is_platform_workspace = true WHERE id = $1")
        .bind(&p.tenant_id)
        .execute(&mut *tx)
        .await
    {
        tracing::error!(error = %e, "platform workspace: marking failed");
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail":"The workspace was created but could not be marked as the platform workspace"})),
        )
            .into_response();
    }
    for code in crate::routes::json_util::TOGGLEABLE_MODULES {
        let _ = sqlx::query(
            r#"INSERT INTO tenant_modules (tenant_id, module_code, enabled) VALUES ($1, $2, true)
               ON CONFLICT (tenant_id, module_code) DO UPDATE SET enabled = true"#,
        )
        .bind(&p.tenant_id)
        .bind(code)
        .execute(&mut *tx)
        .await;
    }
    // A platform admin without a workspace moves into it (same account and password): the
    // apex sign-in then opens the full CRM plus the Platform console.
    let attached = actor_tenant.as_deref().unwrap_or("").is_empty();
    if attached {
        if let Err(e) = attach_platform_admin(&mut tx, &actor_id, &email, &p.tenant_id).await {
            tracing::error!(error = %e, "platform workspace: attaching the platform admin failed");
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail":"The workspace could not be set up"})),
            )
                .into_response();
        }
    }
    if tx.commit().await.is_err() {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail":"db"})),
        )
            .into_response();
    }
    tracing::warn!(actor = %actor_id, tenant_id = %p.tenant_id, slug = %p.slug, attached, "platform: platform workspace created");
    Json(json!({
        "workspace": {
            "id": p.tenant_id, "slug": p.slug, "name": p.name, "loginUrl": tenant_login_url(&p.slug),
        },
        "attached": attached,
        "adminEmail": p.admin_email,
        "adminPassword": if attached { None } else { Some(p.admin_password) },
        "loginUrl": tenant_login_url(&p.slug),
    }))
    .into_response()
}

/// Move a workspace-less platform admin into the platform workspace as its super admin. The
/// account keeps its id, e-mail, password and platform rights. The workspace's own admin with the
/// same e-mail (made by the provisioner) is removed, or set aside when records point at it.
async fn attach_platform_admin(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    actor_id: &str,
    email: &str,
    tenant_id: &str,
) -> Result<(), sqlx::Error> {
    let twins: Vec<String> = sqlx::query_scalar(
        "SELECT id FROM users WHERE tenant_id = $1 AND lower(email) = lower($2) AND id <> $3",
    )
    .bind(tenant_id)
    .bind(email)
    .bind(actor_id)
    .fetch_all(&mut **tx)
    .await?;
    for twin in twins {
        sqlx::query("SAVEPOINT pw_twin").execute(&mut **tx).await?;
        let deleted = sqlx::query("DELETE FROM users WHERE id = $1")
            .bind(&twin)
            .execute(&mut **tx)
            .await;
        if deleted.is_ok() {
            sqlx::query("RELEASE SAVEPOINT pw_twin")
                .execute(&mut **tx)
                .await?;
            continue;
        }
        // Records point at it: keep the row, but free the e-mail and lock it.
        sqlx::query("ROLLBACK TO SAVEPOINT pw_twin")
            .execute(&mut **tx)
            .await?;
        let (local, domain) = email.split_once('@').unwrap_or((email, "invalid"));
        sqlx::query(
            r#"UPDATE users SET email = $2, is_super_user = false, must_change_password = true,
                   hashed_password = 'disabled'
               WHERE id = $1"#,
        )
        .bind(&twin)
        .bind(format!(
            "{local}+replaced-{}@{domain}",
            &twin[twin.len().saturating_sub(6)..]
        ))
        .execute(&mut **tx)
        .await?;
    }
    sqlx::query(
        r#"UPDATE users SET tenant_id = $2, role = 'admin', is_super_user = true
           WHERE id = $1 AND tenant_id IS NULL AND COALESCE(is_platform_admin, false)"#,
    )
    .bind(actor_id)
    .bind(tenant_id)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

/// A workspace-less platform admin joins the existing platform workspace (e.g. one created
/// before accounts were attached automatically).
async fn join_platform_workspace(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let actor_id = match require_platform_admin(&state, &jar, &headers).await {
        Ok(id) => id,
        Err(e) => return e,
    };
    let Some(tid) = crate::routes::platform_admin::management_tenant_id(&state.db).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail": "Create the platform workspace first"})),
        )
            .into_response();
    };
    let actor: Option<(String, Option<String>)> =
        sqlx::query_as("SELECT email, tenant_id FROM users WHERE id = $1")
            .bind(&actor_id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
    let Some((email, actor_tenant)) = actor else {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({"detail":"Platform admin required"})),
        )
            .into_response();
    };
    match actor_tenant.as_deref() {
        Some(t) if t == tid => return Json(json!({"ok": true, "joined": false})).into_response(),
        Some(t) if !t.is_empty() => {
            return (
                StatusCode::CONFLICT,
                Json(json!({"detail": "Your account already belongs to another workspace"})),
            )
                .into_response()
        }
        _ => {}
    }
    let mut tx = match state.db.begin().await {
        Ok(t) => t,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail":"db"})),
            )
                .into_response()
        }
    };
    let _ = unrestrict_rls(&mut tx).await;
    if let Err(e) = attach_platform_admin(&mut tx, &actor_id, &email, &tid).await {
        tracing::error!(error = %e, "platform workspace: join failed");
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail":"Could not join the platform workspace"})),
        )
            .into_response();
    }
    if tx.commit().await.is_err() {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail":"db"})),
        )
            .into_response();
    }
    tracing::warn!(actor = %actor_id, tenant_id = %tid, "platform: platform admin joined the platform workspace");
    Json(json!({"ok": true, "joined": true})).into_response()
}

#[utoipa::path(get, path = "/api/platform/tenants", tag = "platform", responses((status = 200)))]
pub async fn list_tenants(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    if let Err(e) = require_platform_admin(&state, &jar, &headers).await {
        return e;
    }
    let mut tx = match state.db.begin().await {
        Ok(t) => t,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail":"db error"})),
            )
                .into_response()
        }
    };
    let _ = unrestrict_rls(&mut tx).await;
    let rows = sqlx::query_as::<
        _,
        (
            String,
            String,
            Option<String>,
            Option<String>,
            Option<String>,
            Option<chrono::DateTime<chrono::Utc>>,
            Option<String>,
        ),
    >(
        r#"SELECT id, slug, name, status, mode, expires_at, plan
           FROM tenants ORDER BY created_at DESC NULLS LAST LIMIT 200"#,
    )
    .fetch_all(&mut *tx)
    .await
    .unwrap_or_default();
    // Stored module switches, so the edit form shows (and saves back) the real state instead of
    // defaulting every module to on.
    let module_rows: Vec<(String, String, bool)> =
        sqlx::query_as("SELECT tenant_id, module_code, enabled FROM tenant_modules")
            .fetch_all(&mut *tx)
            .await
            .unwrap_or_default();
    let _ = tx.commit().await;
    let mut modules: std::collections::HashMap<String, serde_json::Map<String, serde_json::Value>> =
        std::collections::HashMap::new();
    for (tid, code, enabled) in module_rows {
        modules.entry(tid).or_default().insert(code, json!(enabled));
    }
    let mgmt = crate::routes::platform_admin::management_tenant_id(&state.db).await;
    Json(json!({
        "items": rows.into_iter().map(|(id, slug, name, status, mode, expires, plan)| {
            let mods = modules.remove(&id).map(serde_json::Value::Object);
            json!({
                "id": id,
                "slug": slug,
                "name": name,
                "status": status.unwrap_or_else(|| "active".into()),
                "mode": mode.unwrap_or_else(|| "production".into()),
                "expiresAt": expires,
                "trialEndsAt": expires,
                "plan": plan,
                "isManagement": mgmt.as_deref() == Some(id.as_str()),
                "modules": mods,
            })
        }).collect::<Vec<_>>()
    }))
    .into_response()
}

async fn module_catalog(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    if let Err(e) = require_platform_admin(&state, &jar, &headers).await {
        return e;
    }
    // Parity with FastAPI app.services.tenant_modules.catalog_payload
    let modules = json!([
        {"code":"dashboard","label":"Dashboard","dependsOn":[],"alwaysOn":true,"description":"Workspace home","dependents":[]},
        {"code":"users","label":"Users","dependsOn":[],"alwaysOn":true,"description":"Staff user management","dependents":[]},
        {"code":"settings","label":"Settings","dependsOn":[],"alwaysOn":true,"description":"Workspace settings","dependents":[]},
        {"code":"help","label":"Help","dependsOn":[],"alwaysOn":true,"description":"Help center","dependents":[]},
        {"code":"platform","label":"Platform","dependsOn":[],"alwaysOn":true,"description":"Platform control plane","dependents":[]},
        {"code":"clients","label":"Clients","dependsOn":[],"alwaysOn":false,"description":"Client master data","dependents":["enquiries","client_portal"]},
        {"code":"enquiries","label":"Enquiries","dependsOn":["clients"],"alwaysOn":false,"description":"Enquiries and pricing","dependents":["quotations","customs_partner","compliance_toolkit","doc_ingest"]},
        {"code":"quotations","label":"Quotations","dependsOn":["enquiries"],"alwaysOn":false,"description":"Sales quotations","dependents":["invoices"]},
        {"code":"invoices","label":"Invoices","dependsOn":["quotations"],"alwaysOn":false,"description":"Invoices and payment status","dependents":["shipments","accounting_sync"]},
        {"code":"shipments","label":"Shipments","dependsOn":["invoices"],"alwaysOn":false,"description":"Shipment tracking","dependents":["carrier_intel"]},
        {"code":"carrier_intel","label":"Carrier intel","dependsOn":["shipments"],"alwaysOn":false,"description":"Multi-provider rates assist + ocean/air visibility (SeaRates, Vizion, AIS, CargoAi)","dependents":[]},
        {"code":"client_portal","label":"Client Portal","dependsOn":["clients"],"alwaysOn":false,"description":"Client self-service portal","dependents":[]},
        {"code":"reports","label":"Reports","dependsOn":[],"alwaysOn":false,"description":"Analytics reports","dependents":[]},
        {"code":"bulk_import","label":"Bulk Import","dependsOn":[],"alwaysOn":false,"description":"CSV / spreadsheet import","dependents":[]},
        {"code":"doc_ingest","label":"Document ingest","dependsOn":["enquiries"],"alwaysOn":false,"description":"AI extract from invoices, quotes, packing lists, and BLs into enquiry review","dependents":[]},
        {"code":"email_templates","label":"Email Templates","dependsOn":[],"alwaysOn":false,"description":"Outbound email templates","dependents":[]},
        {"code":"customs_partner","label":"Customs (partner)","dependsOn":["enquiries"],"alwaysOn":false,"description":"Partner-led ICEGATE/CHA customs jobs — references and handoff, not native filing","dependents":[]},
        {"code":"compliance_toolkit","label":"Compliance toolkit","dependsOn":["enquiries"],"alwaysOn":false,"description":"GSTIN/IEC validators, HS helper, doc readiness, DG prompts, compliance pack PDF","dependents":[]},
        {"code":"accounting_sync","label":"Accounting sync","dependsOn":["invoices"],"alwaysOn":false,"description":"Push invoices/payments to QuickBooks, Zoho Books, or TallyPrime (outbox + adapters)","dependents":["tally_agent"]},
        {"code":"tally_agent","label":"Tally agent (add-on)","dependsOn":["accounting_sync"],"alwaysOn":false,"description":"Paid add-on: Windows agent that posts invoices straight into TallyPrime","dependents":[]}
    ]);
    let toggleable = json!([
        "clients",
        "enquiries",
        "quotations",
        "invoices",
        "shipments",
        "carrier_intel",
        "client_portal",
        "reports",
        "bulk_import",
        "doc_ingest",
        "email_templates",
        "customs_partner",
        "compliance_toolkit",
        "accounting_sync",
        "tally_agent"
    ]);
    Json(json!({ "modules": modules, "toggleable": toggleable })).into_response()
}

async fn list_modules(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if let Err(e) = require_platform_admin(&state, &jar, &headers).await {
        return e;
    }
    let rows: Vec<(String, bool)> = sqlx::query_as(
        "SELECT module_code, enabled FROM tenant_modules WHERE tenant_id = $1 ORDER BY module_code",
    )
    .bind(&id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    Json(json!({
        "modules": rows.into_iter().map(|(code, enabled)| json!({
            "moduleCode": code, "enabled": enabled
        })).collect::<Vec<_>>()
    }))
    .into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ModulesBody {
    modules: Vec<ModuleToggle>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ModuleToggle {
    module_code: String,
    enabled: bool,
}

async fn put_modules(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<ModulesBody>,
) -> impl IntoResponse {
    if let Err(e) = require_platform_admin(&state, &jar, &headers).await {
        return e;
    }
    let mut tx = match state.db.begin().await {
        Ok(t) => t,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail":"db"})),
            )
                .into_response()
        }
    };
    let _ = unrestrict_rls(&mut tx).await;
    for m in body.modules {
        let _ = sqlx::query(
            r#"INSERT INTO tenant_modules (tenant_id, module_code, enabled)
               VALUES ($1,$2,$3)
               ON CONFLICT (tenant_id, module_code) DO UPDATE SET enabled = EXCLUDED.enabled"#,
        )
        .bind(&id)
        .bind(&m.module_code)
        .bind(m.enabled)
        .execute(&mut *tx)
        .await;
    }
    let _ = tx.commit().await;
    Json(json!({"ok": true})).into_response()
}

async fn list_admins(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if let Err(e) = require_platform_admin(&state, &jar, &headers).await {
        return e;
    }
    let rows: Vec<(String, String, Option<String>, bool, bool)> = sqlx::query_as(
        r#"SELECT id, email, name, COALESCE(is_super_user,false), COALESCE(is_platform_admin,false)
           FROM users WHERE tenant_id = $1 AND role = 'admin' ORDER BY created_at"#,
    )
    .bind(&id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    let primary = crate::routes::platform_admin::primary_admin_id();
    // The console expects a plain array.
    Json(json!(rows
        .into_iter()
        .map(|(uid, email, name, sup, plat)| json!({
            "id": uid, "email": email, "name": name, "isSuperUser": sup,
            "isPlatformAdmin": plat, "isPrimaryPlatformAdmin": uid == primary,
        }))
        .collect::<Vec<_>>()))
    .into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AddAdminBody {
    email: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    password: Option<String>,
}

async fn add_admin(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<AddAdminBody>,
) -> impl IntoResponse {
    if let Err(e) = require_platform_admin(&state, &jar, &headers).await {
        return e;
    }
    let email = body.email.trim().to_lowercase();
    let password = body.password.clone().unwrap_or_else(|| {
        use rand::Rng;
        const CHARSET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#";
        let mut rng = rand::thread_rng();
        (0..16)
            .map(|_| CHARSET[rng.gen_range(0..CHARSET.len())] as char)
            .collect()
    });
    let Ok(hash) = lcm_auth::hash_password(&password) else {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail":"hash failed"})),
        )
            .into_response();
    };
    let uid = format!("u_{}", &Uuid::new_v4().simple().to_string()[..12]);
    let name = if body.name.trim().is_empty() {
        email.clone()
    } else {
        body.name.trim().to_string()
    };
    let mut tx = match state.db.begin().await {
        Ok(t) => t,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail":"db"})),
            )
                .into_response()
        }
    };
    let _ = unrestrict_rls(&mut tx).await;
    if let Err(e) = sqlx::query(
        r#"INSERT INTO users (id, tenant_id, email, name, role, is_super_user, hashed_password, must_change_password, created_at)
           VALUES ($1,$2,$3,$4,'admin',true,$5,true,NOW())"#,
    )
    .bind(&uid)
    .bind(&id)
    .bind(&email)
    .bind(&name)
    .bind(&hash)
    .execute(&mut *tx)
    .await
    {
        return (
            StatusCode::CONFLICT,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }
    let _ = tx.commit().await;
    Json(json!({
        "id": uid,
        "email": email,
        "adminPassword": password,
    }))
    .into_response()
}

#[derive(Deserialize)]
struct ListQuery {
    status: Option<String>,
}

async fn list_demo_requests(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Query(q): Query<ListQuery>,
) -> impl IntoResponse {
    if let Err(e) = require_platform_admin(&state, &jar, &headers).await {
        return e;
    }
    let mut tx = match state.db.begin().await {
        Ok(t) => t,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail":"db"})),
            )
                .into_response()
        }
    };
    let _ = unrestrict_rls(&mut tx).await;
    let status_f = q.status.unwrap_or_default();
    let rows: Vec<(
        String,
        String,
        String,
        String,
        bool,
        Option<String>,
        Option<String>,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<chrono::DateTime<chrono::Utc>>,
    )> = if status_f.is_empty() {
        sqlx::query_as(
            r#"SELECT id, company_name, contact_name, contact_email, nda_accepted,
                      rfp_deadline, scope_note, status, tenant_id, proposal_file_name,
                      proposal_file_path, created_at
               FROM audit_requests ORDER BY created_at DESC LIMIT 200"#,
        )
        .fetch_all(&mut *tx)
        .await
        .unwrap_or_default()
    } else {
        sqlx::query_as(
            r#"SELECT id, company_name, contact_name, contact_email, nda_accepted,
                      rfp_deadline, scope_note, status, tenant_id, proposal_file_name,
                      proposal_file_path, created_at
               FROM audit_requests WHERE status = $1 ORDER BY created_at DESC LIMIT 200"#,
        )
        .bind(&status_f)
        .fetch_all(&mut *tx)
        .await
        .unwrap_or_default()
    };
    let _ = tx.commit().await;
    Json(
        rows.into_iter()
            .map(
                |(
                    id,
                    company,
                    contact,
                    email,
                    nda,
                    rfp,
                    scope,
                    status,
                    tenant_id,
                    file_name,
                    file_path,
                    created,
                )| {
                    json!({
                        "id": id,
                        "companyName": company,
                        "contactName": contact,
                        "contactEmail": email,
                        "ndaAccepted": nda,
                        "rfpDeadline": rfp,
                        "scopeNote": scope,
                        "status": status,
                        "tenantId": tenant_id,
                        "proposalFileName": file_name,
                        "hasProposal": file_path.map(|p| !p.is_empty()).unwrap_or(false),
                        "createdAt": created,
                    })
                },
            )
            .collect::<Vec<_>>(),
    )
    .into_response()
}

async fn approve_demo_request(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let reviewer = match require_platform_admin(&state, &jar, &headers).await {
        Ok(u) => u,
        Err(e) => return e,
    };
    let mut tx = match state.db.begin().await {
        Ok(t) => t,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail":"db"})),
            )
                .into_response()
        }
    };
    let _ = unrestrict_rls(&mut tx).await;
    let row: Option<(String, String, String, String)> = sqlx::query_as(
        r#"SELECT company_name, contact_name, contact_email, status
           FROM audit_requests WHERE id = $1"#,
    )
    .bind(&id)
    .fetch_optional(&mut *tx)
    .await
    .ok()
    .flatten();
    let Some((company, contact, email, status)) = row else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail":"Pending demo request not found"})),
        )
            .into_response();
    };
    if status != "pending" {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail":"Pending demo request not found"})),
        )
            .into_response();
    }
    let _ = tx.commit().await;

    let mut slug = slugify_company(&company, "demo");
    if !is_valid_tenant_slug(&slug) {
        slug = format!("demo-{}", &Uuid::new_v4().simple().to_string()[..8]);
    }
    // Unique slug
    let mut n = 1;
    loop {
        let exists: Option<(String,)> =
            sqlx::query_as("SELECT id FROM tenants WHERE lower(slug) = lower($1)")
                .bind(&slug)
                .fetch_optional(&state.db)
                .await
                .ok()
                .flatten();
        if exists.is_none() {
            break;
        }
        n += 1;
        slug = format!("{}{}", slugify_company(&company, "demo"), n);
    }

    let provisioned = match provision_tenant(
        &state.db,
        ProvisionInput {
            slug: &slug,
            name: &format!("{company} (Trial)"),
            admin_email: &email,
            admin_name: &contact,
            admin_password: None,
            plan: Some("growth"),
            mode: "sandbox",
            created_via: "platform",
            trial_days: None,
        },
    )
    .await
    {
        Ok(p) => p,
        Err(e) => {
            return (StatusCode::CONFLICT, Json(json!({"detail": e.to_string()}))).into_response()
        }
    };

    let mut tx2 = match state.db.begin().await {
        Ok(t) => t,
        Err(_) => {
            return Json(json!({
                "tenant": { "id": provisioned.tenant_id, "slug": provisioned.slug },
                "adminEmail": provisioned.admin_email,
                "adminPassword": provisioned.admin_password,
                "loginUrl": tenant_login_url(&provisioned.slug),
                "warning": "provisioned but request status update failed",
            }))
            .into_response()
        }
    };
    let _ = unrestrict_rls(&mut tx2).await;
    let _ = sqlx::query(
        r#"UPDATE audit_requests SET status = 'approved', tenant_id = $2,
               reviewed_at = NOW(), reviewed_by = $3 WHERE id = $1"#,
    )
    .bind(&id)
    .bind(&provisioned.tenant_id)
    .bind(&reviewer)
    .execute(&mut *tx2)
    .await;
    let _ = tx2.commit().await;

    // E-mail a one-time "set your password" link — never the password itself.
    let login = tenant_login_url(&provisioned.slug);
    let setup_url = match crate::routes::workspace::issue_account_setup_link(
        &state,
        &provisioned.tenant_id,
        &provisioned.admin_email,
        "admin",
    )
    .await
    {
        Ok(u) => Some(u),
        Err(e) => {
            tracing::error!(error = %format!("{e:#}"), "could not create account-setup link");
            None
        }
    };
    let email_sent = match (crate::brevo::platform_mailer(), setup_url.as_deref()) {
        (Some(m), Some(url)) => {
            let esc = |s: &str| {
                s.replace('&', "&amp;")
                    .replace('<', "&lt;")
                    .replace('>', "&gt;")
                    .replace('"', "&quot;")
            };
            let html = format!(
                "<div style=\"font-family:system-ui,sans-serif;font-size:14px;color:#1f2937\">\
                 <p>Hi {},</p><p>Your Logistics CRM trial workspace is ready.</p>\
                 <p><a href=\"{}\" style=\"display:inline-block;background:#2563eb;color:#fff;padding:10px 16px;text-decoration:none\">Set your password</a></p>\
                 <p>Then sign in at <a href=\"{}\">{}</a> with {}.</p>\
                 <p style=\"color:#6b7280;font-size:12px\">The link works once and expires in 7 days.</p></div>",
                esc(&contact),
                esc(url),
                esc(&login),
                esc(&login),
                esc(&provisioned.admin_email)
            );
            let msg = crate::brevo::message(
                &m,
                &provisioned.admin_email,
                "Your Logistics CRM trial workspace is ready",
                &html,
            );
            match crate::brevo::send(&m, &msg).await {
                Ok(_) => true,
                Err(e) => {
                    tracing::error!(detail = %e.detail(), "workspace-ready e-mail failed");
                    false
                }
            }
        }
        _ => false,
    };
    // The operator only gets the temporary password when the prospect could not be e-mailed.
    let fallback_password = (!email_sent).then(|| provisioned.admin_password.clone());

    Json(json!({
        "tenant": {
            "id": provisioned.tenant_id,
            "slug": provisioned.slug,
            "name": provisioned.name,
            "mode": provisioned.mode,
            "status": "active",
            "plan": provisioned.plan_code,
            "expiresAt": provisioned.expires_at,
            "trialEndsAt": provisioned.expires_at,
        },
        "adminEmail": provisioned.admin_email,
        "adminPassword": fallback_password,
        "setupUrl": setup_url,
        "emailSent": email_sent,
        "loginUrl": login,
    }))
    .into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RejectBody {
    #[serde(default)]
    reason: String,
}

async fn reject_demo_request(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<RejectBody>,
) -> impl IntoResponse {
    let reviewer = match require_platform_admin(&state, &jar, &headers).await {
        Ok(u) => u,
        Err(e) => return e,
    };
    let mut tx = match state.db.begin().await {
        Ok(t) => t,
        Err(_) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail":"db"})),
            )
                .into_response()
        }
    };
    let _ = unrestrict_rls(&mut tx).await;
    let n = sqlx::query(
        r#"UPDATE audit_requests SET status = 'rejected', reject_reason = $2,
               reviewed_at = NOW(), reviewed_by = $3
           WHERE id = $1 AND status = 'pending'"#,
    )
    .bind(&id)
    .bind(body.reason.trim())
    .bind(&reviewer)
    .execute(&mut *tx)
    .await
    .map(|r| r.rows_affected())
    .unwrap_or(0);
    let _ = tx.commit().await;
    if n == 0 {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail":"Pending demo request not found"})),
        )
            .into_response();
    }
    Json(json!({"ok": true})).into_response()
}

async fn download_proposal(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if let Err(e) = require_platform_admin(&state, &jar, &headers).await {
        return e;
    }
    let row: Option<(Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT proposal_file_path, proposal_file_name FROM audit_requests WHERE id = $1",
    )
    .bind(&id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    let Some((Some(path), name)) = row else {
        return (StatusCode::NOT_FOUND, Json(json!({"detail":"No proposal"}))).into_response();
    };
    let bytes = match tokio::fs::read(&path).await {
        Ok(b) => b,
        Err(_) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({"detail":"File missing"})),
            )
                .into_response()
        }
    };
    let fname = name.unwrap_or_else(|| "proposal.bin".into());
    let mut headers_out = HeaderMap::new();
    headers_out.insert(
        axum::http::header::CONTENT_TYPE,
        "application/octet-stream".parse().unwrap(),
    );
    if let Ok(v) = format!("attachment; filename=\"{fname}\"").parse() {
        headers_out.insert(axum::http::header::CONTENT_DISPOSITION, v);
    }
    (headers_out, bytes).into_response()
}

#[derive(Deserialize)]
struct ContactListQuery {
    status: Option<String>,
}

async fn list_contact_inquiries(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Query(q): Query<ContactListQuery>,
) -> impl IntoResponse {
    if let Err(e) = require_platform_admin(&state, &jar, &headers).await {
        return e;
    }
    let status_f = q.status.as_deref().unwrap_or("").trim().to_lowercase();
    let rows: Vec<(
        String,
        String,
        String,
        String,
        Option<String>,
        String,
        String,
        Option<chrono::DateTime<chrono::Utc>>,
        Option<chrono::DateTime<chrono::Utc>>,
    )> = if status_f.is_empty() {
        sqlx::query_as(
            r#"SELECT id, company_name, contact_name, contact_email, phone, message, status,
                      created_at, closed_at
               FROM contact_inquiries ORDER BY created_at DESC LIMIT 200"#,
        )
        .fetch_all(&state.db)
        .await
        .unwrap_or_default()
    } else {
        sqlx::query_as(
            r#"SELECT id, company_name, contact_name, contact_email, phone, message, status,
                      created_at, closed_at
               FROM contact_inquiries WHERE status = $1 ORDER BY created_at DESC LIMIT 200"#,
        )
        .bind(&status_f)
        .fetch_all(&state.db)
        .await
        .unwrap_or_default()
    };

    let items: Vec<_> = rows
        .into_iter()
        .map(
            |(
                id,
                company_name,
                contact_name,
                contact_email,
                phone,
                message,
                status,
                created_at,
                closed_at,
            )| {
                json!({
                    "id": id,
                    "companyName": company_name,
                    "contactName": contact_name,
                    "contactEmail": contact_email,
                    "phone": phone,
                    "message": message,
                    "status": status,
                    "createdAt": created_at,
                    "closedAt": closed_at,
                })
            },
        )
        .collect();
    Json(items).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PatchContactBody {
    status: Option<String>,
}

async fn patch_contact_inquiry(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<PatchContactBody>,
) -> impl IntoResponse {
    if let Err(e) = require_platform_admin(&state, &jar, &headers).await {
        return e;
    }
    let status = body.status.as_deref().unwrap_or("").trim().to_lowercase();
    if status != "pending" && status != "closed" {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail":"status must be pending or closed"})),
        )
            .into_response();
    }
    let res = if status == "closed" {
        sqlx::query(
            r#"UPDATE contact_inquiries
               SET status = 'closed', closed_at = COALESCE(closed_at, NOW())
               WHERE id = $1"#,
        )
        .bind(&id)
        .execute(&state.db)
        .await
    } else {
        sqlx::query(
            r#"UPDATE contact_inquiries
               SET status = 'pending', closed_at = NULL
               WHERE id = $1"#,
        )
        .bind(&id)
        .execute(&state.db)
        .await
    };
    match res {
        Ok(r) if r.rows_affected() > 0 => {
            Json(json!({"ok": true, "id": id, "status": status})).into_response()
        }
        Ok(_) => (
            StatusCode::NOT_FOUND,
            Json(json!({"detail":"Contact inquiry not found"})),
        )
            .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": format!("{e}")})),
        )
            .into_response(),
    }
}

// ---- Public demo request (also mounted from demo_public) ----

pub async fn create_public_demo_request(
    State(state): State<AppState>,
    mut multipart: Multipart,
) -> impl IntoResponse {
    let mut company_name = String::new();
    let mut contact_name = String::new();
    let mut contact_email = String::new();
    let mut nda_accepted = false;
    let mut rfp_deadline: Option<String> = None;
    let mut scope_note: Option<String> = None;
    let mut file_bytes: Option<Vec<u8>> = None;
    let mut file_name: Option<String> = None;

    while let Ok(Some(field)) = multipart.next_field().await {
        let name = field.name().unwrap_or("").to_string();
        match name.as_str() {
            "companyName" | "company_name" => {
                company_name = field.text().await.unwrap_or_default();
            }
            "contactName" | "contact_name" => {
                contact_name = field.text().await.unwrap_or_default();
            }
            "contactEmail" | "contact_email" => {
                contact_email = field.text().await.unwrap_or_default();
            }
            "ndaAccepted" | "nda_accepted" => {
                let v = field.text().await.unwrap_or_default();
                nda_accepted = matches!(v.as_str(), "true" | "1" | "on" | "yes");
            }
            "rfpDeadline" | "rfp_deadline" => {
                let v = field.text().await.unwrap_or_default();
                if !v.is_empty() {
                    rfp_deadline = Some(v);
                }
            }
            "scopeNote" | "scope_note" => {
                let v = field.text().await.unwrap_or_default();
                if !v.is_empty() {
                    scope_note = Some(v);
                }
            }
            "proposal" | "file" | "rfpFile" => {
                file_name = field.file_name().map(|s| s.to_string());
                if let Ok(data) = field.bytes().await {
                    if data.len() > 10 * 1024 * 1024 {
                        return (
                            StatusCode::BAD_REQUEST,
                            Json(json!({"detail":"Proposal file must be ≤ 10MB"})),
                        )
                            .into_response();
                    }
                    if !data.is_empty() {
                        file_bytes = Some(data.to_vec());
                    }
                }
            }
            _ => {}
        }
    }

    // Also accept JSON-only clients via empty multipart — fall through validation
    company_name = company_name.trim().to_string();
    contact_name = contact_name.trim().to_string();
    contact_email = contact_email.trim().to_lowercase();
    if company_name.is_empty() || contact_name.is_empty() || contact_email.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail":"companyName, contactName, and contactEmail are required"})),
        )
            .into_response();
    }
    if !nda_accepted {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail":"NDA / privacy acknowledgement is required"})),
        )
            .into_response();
    }
    if !contact_email.contains('@') {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail":"Invalid email"})),
        )
            .into_response();
    }

    let id = format!("ar_{}", &Uuid::new_v4().simple().to_string()[..12]);
    let mut stored_path: Option<String> = None;
    let mut stored_name = file_name.clone();

    if let Some(bytes) = file_bytes {
        let ext_ok = stored_name
            .as_deref()
            .map(|n| {
                let lower = n.to_lowercase();
                lower.ends_with(".pdf")
                    || lower.ends_with(".docx")
                    || lower.ends_with(".doc")
                    || lower.ends_with(".xlsx")
            })
            .unwrap_or(false);
        if !ext_ok {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({"detail":"Proposal must be PDF, DOC, DOCX, or XLSX"})),
            )
                .into_response();
        }
        let base = std::env::var("DEMO_REQUEST_UPLOAD_DIR")
            .unwrap_or_else(|_| "uploads/demo-requests".into());
        let dir = PathBuf::from(&base).join(&id);
        if tokio::fs::create_dir_all(&dir).await.is_err() {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail":"Could not store upload"})),
            )
                .into_response();
        }
        let fname = stored_name.clone().unwrap_or_else(|| "proposal.bin".into());
        let path = dir.join(&fname);
        if tokio::fs::write(&path, &bytes).await.is_err() {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail":"Could not store upload"})),
            )
                .into_response();
        }
        stored_path = Some(path.to_string_lossy().to_string());
        stored_name = Some(fname);
    }

    let res = sqlx::query(
        r#"INSERT INTO audit_requests (
             id, company_name, contact_name, contact_email, nda_accepted,
             rfp_deadline, scope_note, status, proposal_file_path, proposal_file_name, created_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',$8,$9,NOW())"#,
    )
    .bind(&id)
    .bind(&company_name)
    .bind(&contact_name)
    .bind(&contact_email)
    .bind(nda_accepted)
    .bind(&rfp_deadline)
    .bind(&scope_note)
    .bind(&stored_path)
    .bind(&stored_name)
    .execute(&state.db)
    .await;

    if let Err(e) = res {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": format!("Could not save request: {e}")})),
        )
            .into_response();
    }

    Json(json!({
        "id": id,
        "status": "pending",
        "detail": "Thanks — we will review your demo request and email you when the trial workspace is ready."
    }))
    .into_response()
}

/// JSON body variant for clients that do not send multipart.
pub async fn create_public_demo_request_json(
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> impl IntoResponse {
    let company_name = body
        .get("companyName")
        .or_else(|| body.get("company_name"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let contact_name = body
        .get("contactName")
        .or_else(|| body.get("contact_name"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let contact_email = body
        .get("contactEmail")
        .or_else(|| body.get("contact_email"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_lowercase();
    let nda_accepted = body
        .get("ndaAccepted")
        .or_else(|| body.get("nda_accepted"))
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let rfp_deadline = body
        .get("rfpDeadline")
        .or_else(|| body.get("rfp_deadline"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let scope_note = body
        .get("scopeNote")
        .or_else(|| body.get("scope_note"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    if company_name.is_empty() || contact_name.is_empty() || contact_email.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail":"companyName, contactName, and contactEmail are required"})),
        )
            .into_response();
    }
    if !nda_accepted {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail":"NDA / privacy acknowledgement is required"})),
        )
            .into_response();
    }

    let id = format!("ar_{}", &Uuid::new_v4().simple().to_string()[..12]);
    let res = sqlx::query(
        r#"INSERT INTO audit_requests (
             id, company_name, contact_name, contact_email, nda_accepted,
             rfp_deadline, scope_note, status, created_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',NOW())"#,
    )
    .bind(&id)
    .bind(&company_name)
    .bind(&contact_name)
    .bind(&contact_email)
    .bind(nda_accepted)
    .bind(&rfp_deadline)
    .bind(&scope_note)
    .execute(&state.db)
    .await;

    if let Err(e) = res {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": format!("Could not save request: {e}")})),
        )
            .into_response();
    }

    Json(json!({
        "id": id,
        "status": "pending",
        "detail": "Thanks — we will review your demo request and email you when the trial workspace is ready."
    }))
    .into_response()
}
