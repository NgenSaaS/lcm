//! Platform console actions the web app calls: edit a tenant (name, status, plan, modules),
//! grant/revoke platform-admin access, and export a tenant's data.
//!
//! Platform-admin access is cross-tenant, so granting it is deliberately narrow: only the primary
//! platform admin (`PLATFORM_PRIMARY_ADMIN_ID`, default `u_platform_admin`) may do it, only for
//! users of the management workspace (`PLATFORM_MANAGEMENT_TENANT_ID`), and the action is
//! disabled while that variable is unset.

use crate::provision::unrestrict_rls;
use crate::state::AppState;
use axum::extract::{Path, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, patch, post};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::io::Write;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/platform/tenants/{id}", patch(update_tenant))
        .route(
            "/api/platform/tenants/{id}/admins/{user_id}/platform-access",
            patch(set_platform_access),
        )
        .route("/api/platform/tenants/{id}/export", post(export_tenant))
        .route("/api/platform/exports/{job_id}", get(download_export))
}

/// Module codes a platform admin may switch on/off (the rest are always on).
pub const TOGGLEABLE_MODULES: &[&str] = &[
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
    "tally_agent",
];

pub fn primary_admin_id() -> String {
    std::env::var("PLATFORM_PRIMARY_ADMIN_ID")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "u_platform_admin".into())
}

fn management_tenant_id_env() -> Option<String> {
    std::env::var("PLATFORM_MANAGEMENT_TENANT_ID")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

/// The platform's own workspace (the "platform tenant"): `PLATFORM_MANAGEMENT_TENANT_ID` when
/// set, otherwise the tenant marked `is_platform_workspace` (created from the platform console).
pub async fn management_tenant_id(db: &sqlx::PgPool) -> Option<String> {
    if let Some(id) = management_tenant_id_env() {
        return Some(id);
    }
    sqlx::query_scalar::<_, String>("SELECT id FROM tenants WHERE is_platform_workspace LIMIT 1")
        .fetch_optional(db)
        .await
        .ok()
        .flatten()
}

fn err(status: StatusCode, detail: impl Into<String>) -> Response {
    (status, Json(json!({ "detail": detail.into() }))).into_response()
}

fn internal(context: &str, e: &dyn std::fmt::Display) -> Response {
    tracing::error!(error = %e, context, "platform request failed");
    err(StatusCode::INTERNAL_SERVER_ERROR, "Request failed")
}

/// Returns the calling platform admin's user id.
#[allow(clippy::result_large_err)] // axum Response as the error is intentional (Clippy 1.100+ also checks async fns)
async fn platform_admin(
    state: &AppState,
    jar: &CookieJar,
    headers: &HeaderMap,
) -> Result<String, Response> {
    let user = crate::routes::staff::require_authenticated(state, headers, jar)
        .await
        .map_err(|e| e.into_response())?;
    let ok = Some(user.is_platform_admin);
    if ok != Some(true) {
        return Err(err(StatusCode::FORBIDDEN, "Platform admin required"));
    }
    Ok(user.id)
}

#[derive(Deserialize)]
struct TenantPatch {
    name: Option<String>,
    status: Option<String>,
    /// `null` clears the plan; absent leaves it unchanged.
    #[serde(default, deserialize_with = "double_option")]
    plan: Option<Option<String>>,
    modules: Option<Map<String, Value>>,
}

fn double_option<'de, D>(d: D) -> Result<Option<Option<String>>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Ok(Some(Option::<String>::deserialize(d)?))
}

async fn update_tenant(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(b): Json<TenantPatch>,
) -> Response {
    let actor = match platform_admin(&state, &jar, &headers).await {
        Ok(a) => a,
        Err(r) => return r,
    };
    if let Some(s) = &b.status {
        if !matches!(s.as_str(), "active" | "suspended") {
            return err(
                StatusCode::BAD_REQUEST,
                "Status must be active or suspended",
            );
        }
        if s == "suspended" && management_tenant_id(&state.db).await.as_deref() == Some(id.as_str())
        {
            return err(
                StatusCode::BAD_REQUEST,
                "The management workspace cannot be suspended",
            );
        }
    }
    if let Some(n) = &b.name {
        if n.trim().is_empty() || n.len() > 200 {
            return err(StatusCode::BAD_REQUEST, "Name must be 1–200 characters");
        }
    }
    let mut tx = match state.db.begin().await {
        Ok(t) => t,
        Err(e) => return internal("begin", &e),
    };
    let _ = unrestrict_rls(&mut tx).await;
    let exists: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM tenants WHERE id = $1)")
        .bind(&id)
        .fetch_one(&mut *tx)
        .await
        .unwrap_or(false);
    if !exists {
        return err(StatusCode::NOT_FOUND, "Tenant not found");
    }
    if let Some(Some(plan)) = &b.plan {
        let known: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM plans WHERE code = $1)")
            .bind(plan)
            .fetch_one(&mut *tx)
            .await
            .unwrap_or(false);
        if !known {
            return err(StatusCode::BAD_REQUEST, format!("Unknown plan: {plan}"));
        }
    }
    let res = sqlx::query(
        r#"UPDATE tenants SET
             name = COALESCE($2, name),
             status = COALESCE($3, status),
             plan = CASE WHEN $4 THEN $5 ELSE plan END
           WHERE id = $1"#,
    )
    .bind(&id)
    .bind(b.name.as_deref().map(str::trim))
    .bind(b.status.as_deref())
    .bind(b.plan.is_some())
    .bind(b.plan.clone().flatten())
    .execute(&mut *tx)
    .await;
    if let Err(e) = res {
        return internal("update tenant", &e);
    }
    if let Some(mods) = &b.modules {
        for (code, enabled) in mods {
            if !TOGGLEABLE_MODULES.contains(&code.as_str()) {
                continue; // always-on or unknown modules are not stored
            }
            let Some(enabled) = enabled.as_bool() else {
                return err(
                    StatusCode::BAD_REQUEST,
                    format!("Module {code} must be true or false"),
                );
            };
            if let Err(e) = sqlx::query(
                r#"INSERT INTO tenant_modules (tenant_id, module_code, enabled) VALUES ($1,$2,$3)
                   ON CONFLICT (tenant_id, module_code) DO UPDATE SET enabled = EXCLUDED.enabled"#,
            )
            .bind(&id)
            .bind(code)
            .bind(enabled)
            .execute(&mut *tx)
            .await
            {
                return internal("modules", &e);
            }
        }
    }
    if let Err(e) = tx.commit().await {
        return internal("commit", &e);
    }
    tracing::info!(tenant_id = %id, actor = %actor, status = ?b.status, "platform: tenant updated");
    Json(json!({"ok": true, "id": id})).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AccessBody {
    is_platform_admin: bool,
}

async fn set_platform_access(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path((tenant_id, user_id)): Path<(String, String)>,
    Json(b): Json<AccessBody>,
) -> Response {
    let actor = match platform_admin(&state, &jar, &headers).await {
        Ok(a) => a,
        Err(r) => return r,
    };
    if actor != primary_admin_id() {
        return err(
            StatusCode::FORBIDDEN,
            "Only the primary platform admin can change platform access",
        );
    }
    let Some(mgmt) = management_tenant_id(&state.db).await else {
        return err(
            StatusCode::FORBIDDEN,
            "Platform access can only be granted to the platform workspace, and none is set up yet",
        );
    };
    if tenant_id != mgmt {
        return err(
            StatusCode::FORBIDDEN,
            "Platform access can only be granted to management workspace users",
        );
    }
    if user_id == actor || user_id == primary_admin_id() {
        return err(
            StatusCode::BAD_REQUEST,
            "The primary platform admin's access cannot be changed",
        );
    }
    let mut tx = match state.db.begin().await {
        Ok(t) => t,
        Err(e) => return internal("begin", &e),
    };
    let _ = unrestrict_rls(&mut tx).await;
    let n = match sqlx::query(
        "UPDATE users SET is_platform_admin = $3 WHERE id = $1 AND tenant_id = $2 AND role = 'admin'",
    )
    .bind(&user_id)
    .bind(&tenant_id)
    .bind(b.is_platform_admin)
    .execute(&mut *tx)
    .await
    {
        Ok(r) => r.rows_affected(),
        Err(e) => return internal("platform access", &e),
    };
    if n == 0 {
        return err(StatusCode::NOT_FOUND, "Admin not found in this workspace");
    }
    if let Err(e) = tx.commit().await {
        return internal("commit", &e);
    }
    tracing::warn!(actor = %actor, user_id = %user_id, granted = b.is_platform_admin, "platform: platform-admin access changed");
    Json(json!({"ok": true, "id": user_id, "isPlatformAdmin": b.is_platform_admin})).into_response()
}

// ── tenant export ────────────────────────────────────────────────────────────────────────────

/// Columns never exported (credentials and secrets).
const REDACTED_COLUMNS: &[(&str, &str)] = &[
    ("users", "hashed_password"),
    ("brevo_settings", "api_key"),
    ("invites", "token_hash"),
];

fn export_dir() -> std::path::PathBuf {
    std::path::PathBuf::from(
        std::env::var("TENANT_EXPORT_DIR").unwrap_or_else(|_| "/app/uploads/exports".into()),
    )
}

fn valid_job_id(s: &str) -> bool {
    s.starts_with("exp_")
        && s.len() <= 64
        && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// Every public table with a `tenant_id` column (base tables only), plus the tenant row itself.
async fn tenant_tables(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
) -> Result<Vec<String>, sqlx::Error> {
    sqlx::query_scalar(
        r#"SELECT c.table_name::text FROM information_schema.columns c
           JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
           WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id' AND t.table_type = 'BASE TABLE'
           ORDER BY 1"#,
    )
    .fetch_all(&mut **tx)
    .await
}

fn redact(table: &str, mut row: Value) -> Value {
    if let Some(o) = row.as_object_mut() {
        for (t, c) in REDACTED_COLUMNS {
            if *t == table && o.contains_key(*c) {
                o.insert((*c).to_string(), json!("[redacted]"));
            }
        }
        for k in [
            "mfa_secret",
            "totp_secret",
            "refresh_token",
            "client_secret",
            "access_token",
            "webhook_secret",
        ] {
            if o.contains_key(k) {
                o.insert(k.to_string(), json!("[redacted]"));
            }
        }
    }
    row
}

async fn export_tenant(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    let actor = match platform_admin(&state, &jar, &headers).await {
        Ok(a) => a,
        Err(r) => return r,
    };
    let mut tx = match state.db.begin().await {
        Ok(t) => t,
        Err(e) => return internal("begin", &e),
    };
    let _ = unrestrict_rls(&mut tx).await;
    let tenant: Option<Value> =
        sqlx::query_scalar("SELECT to_jsonb(t) FROM tenants t WHERE id = $1")
            .bind(&id)
            .fetch_optional(&mut *tx)
            .await
            .ok()
            .flatten();
    let Some(tenant) = tenant else {
        return err(StatusCode::NOT_FOUND, "Tenant not found");
    };
    let tables = match tenant_tables(&mut tx).await {
        Ok(t) => t,
        Err(e) => return internal("tables", &e),
    };
    let job_id = format!("exp_{}", uuid::Uuid::new_v4().simple());
    let dir = export_dir();
    if let Err(e) = std::fs::create_dir_all(&dir) {
        return internal("export dir", &e);
    }
    let path = dir.join(format!("{job_id}.zip"));
    let file = match std::fs::File::create(&path) {
        Ok(f) => f,
        Err(e) => return internal("export file", &e),
    };
    let mut zip = zip::ZipWriter::new(file);
    let opts = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    let mut counts = Map::new();
    let write = |zip: &mut zip::ZipWriter<std::fs::File>,
                 name: &str,
                 rows: &[Value]|
     -> std::io::Result<()> {
        zip.start_file(name, opts).map_err(std::io::Error::other)?;
        for r in rows {
            zip.write_all(r.to_string().as_bytes())?;
            zip.write_all(b"\n")?;
        }
        Ok(())
    };
    if let Err(e) = write(&mut zip, "tenant.jsonl", &[tenant]) {
        return internal("zip", &e);
    }
    for table in &tables {
        // Table names come from information_schema, quoted as identifiers.
        let sql = format!(
            "SELECT to_jsonb(x) FROM public.\"{}\" x WHERE tenant_id = $1",
            table.replace('"', "\"\"")
        );
        let rows: Vec<Value> = match sqlx::query_scalar(&sql).bind(&id).fetch_all(&mut *tx).await {
            Ok(r) => r,
            Err(e) => return internal("export table", &e),
        };
        let rows: Vec<Value> = rows.into_iter().map(|r| redact(table, r)).collect();
        counts.insert(table.clone(), json!(rows.len()));
        if rows.is_empty() {
            continue;
        }
        if let Err(e) = write(&mut zip, &format!("{table}.jsonl"), &rows) {
            return internal("zip", &e);
        }
    }
    let manifest = json!({
        "tenantId": id, "jobId": job_id, "exportedAt": chrono::Utc::now(), "exportedBy": actor,
        "format": "One JSON object per line per table. Credentials are redacted.", "rowCounts": counts,
    });
    if let Err(e) = zip
        .start_file("manifest.json", opts)
        .map_err(std::io::Error::other)
        .and_then(|_| {
            zip.write_all(
                serde_json::to_string_pretty(&manifest)
                    .unwrap_or_default()
                    .as_bytes(),
            )
        })
    {
        return internal("zip", &e);
    }
    if let Err(e) = zip.finish() {
        return internal("zip finish", &e);
    }
    drop(tx);
    tracing::warn!(tenant_id = %id, actor = %actor, job_id = %job_id, "platform: tenant data exported");
    Json(json!({
        "jobId": job_id, "status": "completed",
        "downloadUrl": format!("/api/platform/exports/{job_id}"),
        "rowCounts": counts,
    }))
    .into_response()
}

async fn download_export(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(job_id): Path<String>,
) -> Response {
    if let Err(r) = platform_admin(&state, &jar, &headers).await {
        return r;
    }
    if !valid_job_id(&job_id) {
        return err(StatusCode::NOT_FOUND, "Export not found");
    }
    match tokio::fs::read(export_dir().join(format!("{job_id}.zip"))).await {
        Ok(bytes) => (
            [
                (header::CONTENT_TYPE, "application/zip".to_string()),
                (
                    header::CONTENT_DISPOSITION,
                    format!("attachment; filename=\"{job_id}.zip\""),
                ),
            ],
            bytes,
        )
            .into_response(),
        Err(_) => err(StatusCode::NOT_FOUND, "Export not found"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn job_ids_cannot_escape_the_export_dir() {
        assert!(valid_job_id("exp_0123abcd"));
        assert!(!valid_job_id("exp_../../etc/passwd"));
        assert!(!valid_job_id("other"));
    }

    #[test]
    fn secrets_are_redacted() {
        let r = redact(
            "users",
            json!({"id": "u1", "hashed_password": "$argon2", "email": "a@b"}),
        );
        assert_eq!(r["hashed_password"], "[redacted]");
        assert_eq!(r["email"], "a@b");
        let r = redact("brevo_settings", json!({"api_key": "xkeysib"}));
        assert_eq!(r["api_key"], "[redacted]");
        let r = redact("mfa", json!({"totp_secret": "abc"}));
        assert_eq!(r["totp_secret"], "[redacted]");
    }
}
