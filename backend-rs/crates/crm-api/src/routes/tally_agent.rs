//! TallyPrime Windows agent (paid add-on module `tally_agent`).
//!
//! Two audiences:
//! - **Admin API** (`/api/integrations/tally-agent/*`, signed-in admin or boss): download the
//!   installer (only here: it is never a public file), make one-time pairing codes, see and
//!   revoke paired PCs, and set up Tally companies and ledgers.
//! - **Agent API** (`/api/agent/v1/*`, device credential): pair, collect invoice jobs, report
//!   Tally's answer, heartbeat, unpair on uninstall.
//!
//! A device credential is `lta1.<tenant>.<agent>.<secret>`; only a SHA-256 of the secret is kept.
//! It works only on its own workspace's address and only for these agent routes. Uninstalling
//! the agent revokes it, and a new install needs a new pairing code — so a signed-in admin of the
//! workspace has to be involved every time.

use crate::routes::staff::{require_staff, tenant_tx};
use crate::state::AppState;
use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use lcm_tally::{voucher_import_xml, ImportReply, TallyInvoice, TallyLedger, TallyMapping};
use rand::Rng;
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub const PROVIDER: &str = "tally_agent";
pub const MODULE: &str = "tally_agent";
const TOKEN_PREFIX: &str = "lta1";
const LEASE_SECS: i64 = 120;
const MAX_JOBS: i64 = 10;
const PAIRING_TTL_HOURS: i64 = 24;
const PAIRING_ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PAIRING_LOCK_TRIES: u32 = 5;
const PAIRING_LOCK_SECS: u64 = 15 * 60;
/// Agents older than this are asked to update before they get jobs.
const MIN_AGENT_VERSION: &str = "0.1.0";

pub fn router() -> Router<AppState> {
    Router::new()
        // admin
        .route("/api/integrations/tally-agent", get(overview))
        .route("/api/integrations/tally-agent/download", get(download))
        .route(
            "/api/integrations/tally-agent/pairing-codes",
            post(create_pairing_code),
        )
        .route(
            "/api/integrations/tally-agent/agents/{id}/revoke",
            post(revoke_agent),
        )
        .route(
            "/api/integrations/tally-agent/agents/{id}/pause",
            post(pause_agent),
        )
        .route(
            "/api/integrations/tally-agent/companies",
            put(save_companies),
        )
        .route(
            "/api/integrations/tally-agent/companies/{id}",
            delete(delete_company),
        )
        // agent
        .route("/api/agent/v1/pair", post(pair))
        .route("/api/agent/v1/unpair", post(unpair))
        .route("/api/agent/v1/heartbeat", post(heartbeat))
        .route("/api/agent/v1/tally-ledgers", put(put_ledgers))
        .route("/api/agent/v1/jobs", get(lease_jobs))
        .route("/api/agent/v1/jobs/{id}/result", post(job_result))
}

// ── helpers ──────────────────────────────────────────────────────────────────────────────────

fn err(status: StatusCode, detail: &str) -> Response {
    (status, Json(json!({ "detail": detail }))).into_response()
}

fn sha256_hex(s: &str) -> String {
    hex::encode(Sha256::digest(s.as_bytes()))
}

fn eq_ct(a: &str, b: &str) -> bool {
    a.len() == b.len()
        && a.bytes()
            .zip(b.bytes())
            .fold(0u8, |acc, (x, y)| acc | (x ^ y))
            == 0
}

fn random_hex(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    rand::thread_rng().fill(&mut buf[..]);
    hex::encode(buf)
}

/// `XXXX-XXXX-XXXX` from a 32-letter alphabet without look-alikes (60 bits).
pub fn new_pairing_code() -> String {
    let mut rng = rand::thread_rng();
    let chars: Vec<char> = (0..12)
        .map(|_| PAIRING_ALPHABET[rng.gen_range(0..PAIRING_ALPHABET.len())] as char)
        .collect();
    format!(
        "{}-{}-{}",
        chars[0..4].iter().collect::<String>(),
        chars[4..8].iter().collect::<String>(),
        chars[8..12].iter().collect::<String>()
    )
}

/// Upper-case, keep letters and digits only (so `abcd efgh-ijkl` matches `ABCD-EFGH-IJKL`).
pub fn normalize_pairing_code(code: &str) -> String {
    code.chars()
        .filter(char::is_ascii_alphanumeric)
        .map(|c| c.to_ascii_uppercase())
        .collect()
}

pub fn make_token(tenant_id: &str, agent_id: &str, secret: &str) -> String {
    format!("{TOKEN_PREFIX}.{tenant_id}.{agent_id}.{secret}")
}

/// `(tenant, agent, secret)` from a device credential.
pub fn parse_token(token: &str) -> Option<(String, String, String)> {
    let mut parts = token.trim().splitn(4, '.');
    if parts.next()? != TOKEN_PREFIX {
        return None;
    }
    let tenant = parts.next()?.to_string();
    let agent = parts.next()?.to_string();
    let secret = parts.next()?.to_string();
    if tenant.is_empty() || !agent.starts_with("agt_") || secret.len() != 64 {
        return None;
    }
    Some((tenant, agent, secret))
}

fn version_at_least(v: &str, min: &str) -> bool {
    let p = |s: &str| -> Vec<u32> { s.split('.').map(|x| x.parse().unwrap_or(0)).collect() };
    p(v) >= p(min)
}

fn is_manager(u: &lcm_auth::UserRow) -> bool {
    u.role == "admin" || u.role == "boss" || u.is_super_user || u.is_platform_admin
}

/// Paid add-on: on only when the platform switched it on for this workspace (always on in the
/// platform owner's own workspace).
async fn module_on(state: &AppState, tenant_id: &str) -> bool {
    if crate::routes::json_util::is_platform_workspace(&state.db, tenant_id).await {
        return true;
    }
    sqlx::query_scalar::<_, bool>(
        "SELECT enabled FROM tenant_modules WHERE tenant_id = $1 AND module_code = $2",
    )
    .bind(tenant_id)
    .bind(MODULE)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten()
    .unwrap_or(false)
}

#[allow(clippy::result_large_err)] // axum Response as the error is intentional (Clippy 1.100+ also checks async fns)
async fn require_admin(
    state: &AppState,
    headers: &HeaderMap,
    jar: &CookieJar,
) -> Result<lcm_auth::UserRow, Response> {
    let user = require_staff(state, headers, jar)
        .await
        .map_err(|e| e.into_response())?;
    if !is_manager(&user) {
        return Err(err(
            StatusCode::FORBIDDEN,
            "Only an admin or boss can manage the Tally agent",
        ));
    }
    if user.tenant_id.is_empty() {
        return Err(err(
            StatusCode::FORBIDDEN,
            "Open your workspace address to manage the Tally agent",
        ));
    }
    if !module_on(state, &user.tenant_id).await {
        return Err(err(
            StatusCode::FORBIDDEN,
            "The Tally agent add-on is not enabled for this workspace",
        ));
    }
    Ok(user)
}

async fn audit(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: &str,
    actor: Option<&str>,
    action: &str,
    resource_id: &str,
    meta: Value,
) {
    let _ = sqlx::query(
        r#"INSERT INTO audit_events (id, tenant_id, actor_user_id, action, resource_type, resource_id, metadata)
           VALUES ($1, $2, $3, $4, 'tally_agent', $5, $6)"#,
    )
    .bind(format!("aud_{}", random_hex(8)))
    .bind(tenant_id)
    .bind(actor)
    .bind(action)
    .bind(resource_id)
    .bind(meta)
    .execute(&mut **tx)
    .await;
}

fn db_err(e: impl std::fmt::Display) -> Response {
    tracing::error!(error = %e, "tally agent db");
    err(StatusCode::INTERNAL_SERVER_ERROR, "Database error")
}

fn installer_dir() -> std::path::PathBuf {
    std::env::var("TALLY_AGENT_DIR")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "/app/tally-agent".into())
        .into()
}

/// `manifest.json` written by CI next to the installer: `{file, version, sha256, signed}`.
fn installer_manifest() -> Option<Value> {
    let dir = installer_dir();
    let raw = std::fs::read_to_string(dir.join("manifest.json")).ok()?;
    let m: Value = serde_json::from_str(&raw).ok()?;
    let file = m.get("file")?.as_str()?;
    // Never follow a path out of the installer folder.
    if file.contains('/') || file.contains('\\') || file.contains("..") {
        return None;
    }
    dir.join(file).is_file().then_some(m)
}

async fn tenant_slug(state: &AppState, tenant_id: &str) -> (String, String) {
    sqlx::query_as::<_, (String, String)>(
        "SELECT COALESCE(slug,''), COALESCE(name,'') FROM tenants WHERE id = $1",
    )
    .bind(tenant_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten()
    .unwrap_or_default()
}

fn workspace_address(slug: &str) -> String {
    let root = std::env::var("ROOT_DOMAIN").unwrap_or_default();
    if root.is_empty() || slug.is_empty() {
        return String::new();
    }
    format!("https://{slug}.{}", root.trim_start_matches('.'))
}

// ── admin ────────────────────────────────────────────────────────────────────────────────────

async fn overview(State(state): State<AppState>, jar: CookieJar, headers: HeaderMap) -> Response {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let available = !user.tenant_id.is_empty() && module_on(&state, &user.tenant_id).await;
    if !available || !is_manager(&user) {
        return Json(json!({ "available": available, "canManage": is_manager(&user) }))
            .into_response();
    }
    let mut tx = match tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    #[allow(clippy::type_complexity)]
    let agents: Vec<(
        String,
        String,
        String,
        String,
        chrono::DateTime<chrono::Utc>,
        Option<chrono::DateTime<chrono::Utc>>,
        Option<bool>,
        Value,
        Option<String>,
        bool,
        Option<chrono::DateTime<chrono::Utc>>,
        Option<String>,
    )> = match sqlx::query_as(
        r#"SELECT id, name, machine_name, agent_version, created_at, last_seen_at, tally_reachable,
                  tally_companies, last_error, paused, revoked_at, revoked_reason
           FROM accounting_agents
           ORDER BY revoked_at IS NOT NULL, created_at DESC
           LIMIT 50"#,
    )
    .fetch_all(&mut *tx)
    .await
    {
        Ok(r) => r,
        Err(e) => return db_err(e),
    };
    let companies: Vec<(String, String, bool, Value, Value, Option<String>)> = match sqlx::query_as(
        r#"SELECT id, company_name, is_default, mapping, ledgers, sender_agent_id
           FROM accounting_tally_companies ORDER BY is_default DESC, company_name"#,
    )
    .fetch_all(&mut *tx)
    .await
    {
        Ok(r) => r,
        Err(e) => return db_err(e),
    };
    let counts: Vec<(String, i64)> = sqlx::query_as(
        r#"SELECT status, COUNT(*)::bigint FROM accounting_sync_outbox
           WHERE provider = $1 GROUP BY status"#,
    )
    .bind(PROVIDER)
    .fetch_all(&mut *tx)
    .await
    .unwrap_or_default();
    let sent_today: i64 = sqlx::query_scalar(
        r#"SELECT COUNT(*)::bigint FROM accounting_sync_outbox
           WHERE provider = $1 AND status = 'delivered' AND updated_at >= date_trunc('day', NOW())"#,
    )
    .bind(PROVIDER)
    .fetch_one(&mut *tx)
    .await
    .unwrap_or(0);
    let failed: Vec<(
        String,
        String,
        Option<String>,
        Option<String>,
        chrono::DateTime<chrono::Utc>,
    )> = sqlx::query_as(
        r#"SELECT o.id, o.entity_id, i.invoice_id, o.last_error, o.updated_at
               FROM accounting_sync_outbox o
               LEFT JOIN invoices i ON i.id = o.entity_id
               WHERE o.provider = $1 AND o.status = 'dead'
               ORDER BY o.updated_at DESC LIMIT 25"#,
    )
    .bind(PROVIDER)
    .fetch_all(&mut *tx)
    .await
    .unwrap_or_default();
    drop(tx);

    let now = chrono::Utc::now();
    let count = |s: &str| {
        counts
            .iter()
            .find(|(k, _)| k == s)
            .map(|(_, n)| *n)
            .unwrap_or(0)
    };
    let (slug, _) = tenant_slug(&state, &user.tenant_id).await;
    let installer = installer_manifest().map(|m| {
        json!({
            "version": m.get("version"),
            "signed": m.get("signed").and_then(Value::as_bool).unwrap_or(false),
            "sha256": m.get("sha256"),
        })
    });
    Json(json!({
        "available": true,
        "canManage": true,
        "workspaceAddress": workspace_address(&slug),
        "installer": installer,
        "agents": agents.into_iter().map(|a| json!({
            "id": a.0, "name": a.1, "machineName": a.2, "version": a.3,
            "pairedAt": a.4, "lastSeenAt": a.5,
            "online": a.10.is_none() && a.5.map(|t| (now - t).num_seconds() < 180).unwrap_or(false),
            "tallyReachable": a.6, "tallyCompanies": a.7, "lastError": a.8, "paused": a.9,
            "revokedAt": a.10, "revokedReason": a.11,
        })).collect::<Vec<_>>(),
        "companies": companies.into_iter().map(|c| {
            let mapping: TallyMapping = serde_json::from_value(c.3.clone()).unwrap_or_default();
            json!({
                "id": c.0, "companyName": c.1, "isDefault": c.2, "mapping": c.3,
                "ledgers": c.4, "senderAgentId": c.5,
                "problems": mapping.problems(),
            })
        }).collect::<Vec<_>>(),
        "queue": {
            "waiting": count("pending"),
            "inProgress": count("processing"),
            "failed": count("dead"),
            "sentToday": sent_today,
        },
        "failedJobs": failed.into_iter().map(|f| json!({
            "jobId": f.0, "invoiceId": f.1, "invoiceNumber": f.2, "error": f.3, "at": f.4,
        })).collect::<Vec<_>>(),
    }))
    .into_response()
}

/// The installer is served only from here, to a signed-in admin of a workspace with the add-on.
async fn download(State(state): State<AppState>, jar: CookieJar, headers: HeaderMap) -> Response {
    let user = match require_admin(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(r) => return r,
    };
    let Some(m) = installer_manifest() else {
        return err(
            StatusCode::NOT_FOUND,
            "The Tally agent installer is not published yet. Please try again later.",
        );
    };
    let file = m.get("file").and_then(Value::as_str).unwrap_or_default();
    let version = m.get("version").and_then(Value::as_str).unwrap_or("0");
    let bytes = match tokio::fs::read(installer_dir().join(file)).await {
        Ok(b) => b,
        Err(e) => {
            tracing::error!(error = %e, "tally agent installer read");
            return err(StatusCode::NOT_FOUND, "Installer not available");
        }
    };
    let (slug, _) = tenant_slug(&state, &user.tenant_id).await;
    let safe_slug: String = slug
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .collect();
    let safe_version: String = version
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '.')
        .collect();
    if let Ok(mut tx) = tenant_tx(&state, &user.tenant_id).await {
        audit(
            &mut tx,
            &user.tenant_id,
            Some(&user.id),
            "tally_agent.download",
            &safe_version,
            json!({ "version": version }),
        )
        .await;
        let _ = tx.commit().await;
    }
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "application/x-msi")
        .header(
            header::CONTENT_DISPOSITION,
            format!("attachment; filename=\"NgenSaaS-Tally-Agent-{safe_slug}-{safe_version}.msi\""),
        )
        .header(header::CACHE_CONTROL, "no-store")
        .body(Body::from(bytes))
        .unwrap_or_else(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Download failed"))
}

async fn create_pairing_code(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> Response {
    let user = match require_admin(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(r) => return r,
    };
    let code = new_pairing_code();
    let expires = chrono::Utc::now() + chrono::Duration::hours(PAIRING_TTL_HOURS);
    let mut tx = match tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    // One live code at a time: a new code retires the unused ones.
    let _ = sqlx::query(
        "UPDATE accounting_agent_pairing_codes SET expires_at = NOW() WHERE used_at IS NULL AND expires_at > NOW()",
    )
    .execute(&mut *tx)
    .await;
    if let Err(e) = sqlx::query(
        r#"INSERT INTO accounting_agent_pairing_codes (code_sha256, tenant_id, created_by, expires_at)
           VALUES ($1, $2, $3, $4)"#,
    )
    .bind(sha256_hex(&normalize_pairing_code(&code)))
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(expires)
    .execute(&mut *tx)
    .await
    {
        return db_err(e);
    }
    audit(
        &mut tx,
        &user.tenant_id,
        Some(&user.id),
        "tally_agent.pairing_code",
        "",
        json!({}),
    )
    .await;
    if let Err(e) = tx.commit().await {
        return db_err(e);
    }
    let (slug, _) = tenant_slug(&state, &user.tenant_id).await;
    Json(json!({
        "code": code,
        "expiresAt": expires,
        "workspaceAddress": workspace_address(&slug),
    }))
    .into_response()
}

/// Revoked or uninstalled: release the companies it was sending for and hand its leased jobs back.
async fn release_agent(tx: &mut sqlx::Transaction<'_, sqlx::Postgres>, agent_id: &str) {
    let _ = sqlx::query(
        "UPDATE accounting_tally_companies SET sender_agent_id = NULL WHERE sender_agent_id = $1",
    )
    .bind(agent_id)
    .execute(&mut **tx)
    .await;
    let _ = sqlx::query(
        r#"UPDATE accounting_sync_outbox SET status = 'pending', leased_until = NULL, leased_by = NULL,
                  updated_at = NOW()
           WHERE provider = $1 AND status = 'processing' AND leased_by = $2"#,
    )
    .bind(PROVIDER)
    .bind(agent_id)
    .execute(&mut **tx)
    .await;
}

async fn revoke_agent(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    let user = match require_admin(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(r) => return r,
    };
    let mut tx = match tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let n = sqlx::query(
        r#"UPDATE accounting_agents SET revoked_at = NOW(), revoked_reason = 'revoked'
           WHERE id = $1 AND revoked_at IS NULL"#,
    )
    .bind(&id)
    .execute(&mut *tx)
    .await
    .map(|r| r.rows_affected())
    .unwrap_or(0);
    if n == 0 {
        return err(StatusCode::NOT_FOUND, "Agent not found or already revoked");
    }
    release_agent(&mut tx, &id).await;
    audit(
        &mut tx,
        &user.tenant_id,
        Some(&user.id),
        "tally_agent.revoke",
        &id,
        json!({}),
    )
    .await;
    if let Err(e) = tx.commit().await {
        return db_err(e);
    }
    Json(json!({ "id": id, "revoked": true })).into_response()
}

#[derive(Deserialize)]
struct PauseBody {
    paused: bool,
}

async fn pause_agent(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<PauseBody>,
) -> Response {
    let user = match require_admin(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(r) => return r,
    };
    let mut tx = match tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let n = sqlx::query(
        "UPDATE accounting_agents SET paused = $2 WHERE id = $1 AND revoked_at IS NULL",
    )
    .bind(&id)
    .bind(body.paused)
    .execute(&mut *tx)
    .await
    .map(|r| r.rows_affected())
    .unwrap_or(0);
    if n == 0 {
        return err(StatusCode::NOT_FOUND, "Agent not found");
    }
    let action = if body.paused {
        "tally_agent.pause"
    } else {
        "tally_agent.resume"
    };
    audit(
        &mut tx,
        &user.tenant_id,
        Some(&user.id),
        action,
        &id,
        json!({}),
    )
    .await;
    if let Err(e) = tx.commit().await {
        return db_err(e);
    }
    Json(json!({ "id": id, "paused": body.paused })).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CompanyIn {
    id: Option<String>,
    company_name: String,
    #[serde(default)]
    is_default: bool,
    #[serde(default)]
    mapping: TallyMapping,
    /// `None` keeps the current sender; `Some("")` clears it.
    sender_agent_id: Option<String>,
}

#[derive(Deserialize)]
struct CompaniesBody {
    companies: Vec<CompanyIn>,
}

async fn save_companies(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<CompaniesBody>,
) -> Response {
    let user = match require_admin(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(r) => return r,
    };
    if body.companies.is_empty() || body.companies.len() > 20 {
        return err(StatusCode::BAD_REQUEST, "Send between 1 and 20 companies");
    }
    if body
        .companies
        .iter()
        .any(|c| c.company_name.trim().is_empty() || c.company_name.len() > 200)
    {
        return err(
            StatusCode::BAD_REQUEST,
            "Every company needs a name (up to 200 characters)",
        );
    }
    let defaults = body.companies.iter().filter(|c| c.is_default).count();
    if defaults > 1 {
        return err(
            StatusCode::BAD_REQUEST,
            "Only one company can be the default",
        );
    }
    let mut tx = match tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    if defaults == 1 {
        let _ = sqlx::query("UPDATE accounting_tally_companies SET is_default = FALSE")
            .execute(&mut *tx)
            .await;
    }
    for c in &body.companies {
        let mapping = serde_json::to_value(&c.mapping).unwrap_or_else(|_| json!({}));
        let id =
            c.id.clone()
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| format!("tco_{}", random_hex(8)));
        let res = sqlx::query(
            r#"INSERT INTO accounting_tally_companies (id, tenant_id, company_name, is_default, mapping, updated_by, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, NOW())
               ON CONFLICT (tenant_id, company_name) DO UPDATE SET
                 is_default = EXCLUDED.is_default OR accounting_tally_companies.is_default AND $4,
                 mapping = EXCLUDED.mapping, updated_by = EXCLUDED.updated_by, updated_at = NOW()"#,
        )
        .bind(&id)
        .bind(&user.tenant_id)
        .bind(c.company_name.trim())
        .bind(c.is_default)
        .bind(&mapping)
        .bind(&user.id)
        .execute(&mut *tx)
        .await;
        if let Err(e) = res {
            return db_err(e);
        }
        if let Some(sender) = &c.sender_agent_id {
            let _ = sqlx::query(
                "UPDATE accounting_tally_companies SET sender_agent_id = NULLIF($2, '') WHERE tenant_id = $1 AND company_name = $3",
            )
            .bind(&user.tenant_id)
            .bind(sender)
            .bind(c.company_name.trim())
            .execute(&mut *tx)
            .await;
        }
    }
    // Always exactly one default when any company exists.
    let _ = sqlx::query(
        r#"UPDATE accounting_tally_companies SET is_default = TRUE
           WHERE id = (SELECT id FROM accounting_tally_companies ORDER BY updated_at LIMIT 1)
             AND NOT EXISTS (SELECT 1 FROM accounting_tally_companies WHERE is_default)"#,
    )
    .execute(&mut *tx)
    .await;
    audit(
        &mut tx,
        &user.tenant_id,
        Some(&user.id),
        "tally_agent.mapping",
        "",
        json!({ "companies": body.companies.iter().map(|c| c.company_name.clone()).collect::<Vec<_>>() }),
    )
    .await;
    if let Err(e) = tx.commit().await {
        return db_err(e);
    }
    Json(json!({ "saved": body.companies.len() })).into_response()
}

async fn delete_company(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    let user = match require_admin(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(r) => return r,
    };
    let mut tx = match tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let n = sqlx::query("DELETE FROM accounting_tally_companies WHERE id = $1")
        .bind(&id)
        .execute(&mut *tx)
        .await
        .map(|r| r.rows_affected())
        .unwrap_or(0);
    if n == 0 {
        return err(StatusCode::NOT_FOUND, "Company not found");
    }
    audit(
        &mut tx,
        &user.tenant_id,
        Some(&user.id),
        "tally_agent.company_removed",
        &id,
        json!({}),
    )
    .await;
    if let Err(e) = tx.commit().await {
        return db_err(e);
    }
    StatusCode::NO_CONTENT.into_response()
}

// ── agent ────────────────────────────────────────────────────────────────────────────────────

struct Agent {
    tenant_id: String,
    id: String,
    paused: bool,
}

/// Workspace named by the request's host (or `X-Tenant-Slug` in development).
async fn host_tenant(state: &AppState, headers: &HeaderMap) -> Option<String> {
    let root = std::env::var("ROOT_DOMAIN").unwrap_or_default();
    let slug = lcm_tenant::resolve_slug_from_headers(headers, &root)?;
    sqlx::query_scalar("SELECT id FROM tenants WHERE lower(slug) = lower($1) LIMIT 1")
        .bind(&slug)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten()
}

fn bearer(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(header::AUTHORIZATION)?
        .to_str()
        .ok()?
        .strip_prefix("Bearer ")
}

/// Device credential → agent. Refused when revoked, on another workspace's address, or when the
/// add-on is off.
#[allow(clippy::result_large_err)] // axum Response as the error is intentional (Clippy 1.100+ also checks async fns)
async fn require_agent(state: &AppState, headers: &HeaderMap) -> Result<Agent, Response> {
    let unauthorized = || {
        err(
            StatusCode::UNAUTHORIZED,
            "This PC is not paired. Pair it again with a code from your workspace.",
        )
    };
    let (tenant_id, agent_id, secret) = bearer(headers)
        .and_then(parse_token)
        .ok_or_else(unauthorized)?;
    // The credential works only on its own workspace's address (never the apex or another one).
    if host_tenant(state, headers).await.as_deref() != Some(tenant_id.as_str()) {
        return Err(unauthorized());
    }
    let mut tx = tenant_tx(state, &tenant_id)
        .await
        .map_err(|_| unauthorized())?;
    let row: Option<(String, Option<chrono::DateTime<chrono::Utc>>, bool)> = sqlx::query_as(
        "SELECT secret_sha256, revoked_at, paused FROM accounting_agents WHERE id = $1",
    )
    .bind(&agent_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(db_err)?;
    drop(tx);
    let Some((hash, revoked, paused)) = row else {
        return Err(unauthorized());
    };
    if revoked.is_some() || !eq_ct(&hash, &sha256_hex(&secret)) {
        return Err(unauthorized());
    }
    if !module_on(state, &tenant_id).await {
        return Err(err(
            StatusCode::FORBIDDEN,
            "The Tally agent add-on is not enabled for this workspace",
        ));
    }
    Ok(Agent {
        tenant_id,
        id: agent_id,
        paused,
    })
}

/// Failed pairing tries per workspace, in memory: five wrong codes lock pairing for 15 minutes.
static PAIR_FAILS: Mutex<Option<HashMap<String, (u32, Instant)>>> = Mutex::new(None);

fn pairing_locked(tenant: &str) -> bool {
    let mut g = PAIR_FAILS.lock().unwrap_or_else(|p| p.into_inner());
    let map = g.get_or_insert_with(HashMap::new);
    match map.get(tenant) {
        Some((n, since)) if since.elapsed() < Duration::from_secs(PAIRING_LOCK_SECS) => {
            *n >= PAIRING_LOCK_TRIES
        }
        Some(_) => {
            map.remove(tenant);
            false
        }
        None => false,
    }
}

fn pairing_failed(tenant: &str) {
    let mut g = PAIR_FAILS.lock().unwrap_or_else(|p| p.into_inner());
    let map = g.get_or_insert_with(HashMap::new);
    let e = map.entry(tenant.to_string()).or_insert((0, Instant::now()));
    if e.1.elapsed() >= Duration::from_secs(PAIRING_LOCK_SECS) {
        *e = (0, Instant::now());
    }
    e.0 += 1;
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PairBody {
    code: String,
    #[serde(default)]
    machine_name: String,
    #[serde(default)]
    agent_version: String,
}

fn clip(s: &str, n: usize) -> String {
    s.chars().filter(|c| !c.is_control()).take(n).collect()
}

async fn pair(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<PairBody>,
) -> Response {
    let root = std::env::var("ROOT_DOMAIN").unwrap_or_default();
    let Some(slug) = lcm_tenant::resolve_slug_from_headers(&headers, &root) else {
        return err(
            StatusCode::BAD_REQUEST,
            "Use your workspace address (for example https://yourcompany.ngensaas.shop)",
        );
    };
    let tenant: Option<(String, String)> = sqlx::query_as(
        "SELECT id, COALESCE(name,'') FROM tenants WHERE lower(slug) = lower($1) LIMIT 1",
    )
    .bind(&slug)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    let Some((tenant_id, tenant_name)) = tenant else {
        return err(StatusCode::NOT_FOUND, "Workspace not found");
    };
    if pairing_locked(&tenant_id) {
        return err(
            StatusCode::TOO_MANY_REQUESTS,
            "Too many wrong pairing codes. Wait 15 minutes, then make a new code in your workspace.",
        );
    }
    if !module_on(&state, &tenant_id).await {
        return err(
            StatusCode::FORBIDDEN,
            "The Tally agent add-on is not enabled for this workspace",
        );
    }
    let code = normalize_pairing_code(&body.code);
    if code.len() != 12 {
        pairing_failed(&tenant_id);
        return err(StatusCode::BAD_REQUEST, "That pairing code is not valid");
    }
    let mut tx = match tenant_tx(&state, &tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let row: Option<(
        Option<chrono::DateTime<chrono::Utc>>,
        chrono::DateTime<chrono::Utc>,
        Option<String>,
    )> = match sqlx::query_as(
        r#"SELECT used_at, expires_at, created_by FROM accounting_agent_pairing_codes
               WHERE code_sha256 = $1 FOR UPDATE"#,
    )
    .bind(sha256_hex(&code))
    .fetch_optional(&mut *tx)
    .await
    {
        Ok(r) => r,
        Err(e) => return db_err(e),
    };
    let valid = matches!(&row, Some((None, exp, _)) if *exp > chrono::Utc::now());
    if !valid {
        drop(tx);
        pairing_failed(&tenant_id);
        return err(
            StatusCode::UNAUTHORIZED,
            "That pairing code is wrong, used or expired. Make a new one in your workspace.",
        );
    }
    let created_by = row.and_then(|r| r.2);
    let agent_id = format!("agt_{}", random_hex(8));
    let secret = random_hex(32);
    let machine = clip(&body.machine_name, 120);
    if let Err(e) = sqlx::query(
        r#"INSERT INTO accounting_agents (id, tenant_id, name, machine_name, agent_version, secret_sha256, created_by, last_seen_at)
           VALUES ($1, $2, $3, $3, $4, $5, $6, NOW())"#,
    )
    .bind(&agent_id)
    .bind(&tenant_id)
    .bind(&machine)
    .bind(clip(&body.agent_version, 32))
    .bind(sha256_hex(&secret))
    .bind(&created_by)
    .execute(&mut *tx)
    .await
    {
        return db_err(e);
    }
    let _ = sqlx::query(
        "UPDATE accounting_agent_pairing_codes SET used_at = NOW(), used_by_agent = $2 WHERE code_sha256 = $1",
    )
    .bind(sha256_hex(&code))
    .bind(&agent_id)
    .execute(&mut *tx)
    .await;
    audit(
        &mut tx,
        &tenant_id,
        created_by.as_deref(),
        "tally_agent.paired",
        &agent_id,
        json!({ "machine": machine }),
    )
    .await;
    if let Err(e) = tx.commit().await {
        return db_err(e);
    }
    Json(json!({
        "agentId": agent_id,
        "token": make_token(&tenant_id, &agent_id, &secret),
        "workspaceName": tenant_name,
        "workspaceAddress": workspace_address(&slug),
    }))
    .into_response()
}

/// Called by the uninstaller: the credential stops working at once, so a reinstall needs a new
/// pairing code from a signed-in admin.
async fn unpair(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let agent = match require_agent(&state, &headers).await {
        Ok(a) => a,
        Err(r) => return r,
    };
    let mut tx = match tenant_tx(&state, &agent.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let _ = sqlx::query(
        "UPDATE accounting_agents SET revoked_at = NOW(), revoked_reason = 'uninstalled' WHERE id = $1 AND revoked_at IS NULL",
    )
    .bind(&agent.id)
    .execute(&mut *tx)
    .await;
    release_agent(&mut tx, &agent.id).await;
    audit(
        &mut tx,
        &agent.tenant_id,
        None,
        "tally_agent.uninstalled",
        &agent.id,
        json!({}),
    )
    .await;
    if let Err(e) = tx.commit().await {
        return db_err(e);
    }
    Json(json!({ "unpaired": true })).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct HeartbeatBody {
    #[serde(default)]
    agent_version: String,
    #[serde(default)]
    machine_name: String,
    #[serde(default)]
    tally_reachable: bool,
    #[serde(default)]
    companies: Vec<String>,
    #[serde(default)]
    error: Option<String>,
}

async fn heartbeat(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<HeartbeatBody>,
) -> Response {
    let agent = match require_agent(&state, &headers).await {
        Ok(a) => a,
        Err(r) => return r,
    };
    let mut tx = match tenant_tx(&state, &agent.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let companies: Vec<String> = body
        .companies
        .iter()
        .take(50)
        .map(|c| clip(c, 200))
        .collect();
    let _ = sqlx::query(
        r#"UPDATE accounting_agents SET last_seen_at = NOW(), agent_version = $2,
                  machine_name = CASE WHEN $3 = '' THEN machine_name ELSE $3 END,
                  tally_reachable = $4, tally_companies = $5, last_error = $6
           WHERE id = $1"#,
    )
    .bind(&agent.id)
    .bind(clip(&body.agent_version, 32))
    .bind(clip(&body.machine_name, 120))
    .bind(body.tally_reachable)
    .bind(json!(companies))
    .bind(body.error.as_deref().map(|e| clip(e, 500)))
    .execute(&mut *tx)
    .await;
    let configured: Vec<(String, String, bool, Value, Option<String>)> = sqlx::query_as(
        "SELECT id, company_name, is_default, mapping, sender_agent_id FROM accounting_tally_companies ORDER BY is_default DESC, company_name",
    )
    .fetch_all(&mut *tx)
    .await
    .unwrap_or_default();
    let _ = tx.commit().await;
    Json(json!({
        "paused": agent.paused,
        "minVersion": MIN_AGENT_VERSION,
        "updateRequired": !version_at_least(&body.agent_version, MIN_AGENT_VERSION),
        "companies": configured.into_iter().map(|c| {
            let m: TallyMapping = serde_json::from_value(c.3).unwrap_or_default();
            json!({
                "id": c.0, "companyName": c.1, "isDefault": c.2,
                "ready": m.problems().is_empty(), "problems": m.problems(),
                "senderAgentId": c.4,
            })
        }).collect::<Vec<_>>(),
    }))
    .into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LedgersBody {
    company_name: String,
    ledgers: Vec<TallyLedger>,
}

/// The agent uploads the ledger list it read from Tally, for the mapping drop-downs. A company
/// seen for the first time is added (the first one becomes the default).
async fn put_ledgers(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<LedgersBody>,
) -> Response {
    let agent = match require_agent(&state, &headers).await {
        Ok(a) => a,
        Err(r) => return r,
    };
    let name = clip(body.company_name.trim(), 200);
    if name.is_empty() {
        return err(StatusCode::BAD_REQUEST, "companyName is required");
    }
    let ledgers: Vec<TallyLedger> = body
        .ledgers
        .into_iter()
        .take(5000)
        .map(|l| TallyLedger {
            name: clip(&l.name, 200),
            parent: clip(&l.parent, 200),
        })
        .collect();
    let mut tx = match tenant_tx(&state, &agent.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let res = sqlx::query(
        r#"INSERT INTO accounting_tally_companies (id, tenant_id, company_name, is_default, ledgers, updated_at)
           VALUES ($1, $2, $3, NOT EXISTS (SELECT 1 FROM accounting_tally_companies), $4, NOW())
           ON CONFLICT (tenant_id, company_name) DO UPDATE SET ledgers = EXCLUDED.ledgers, updated_at = NOW()"#,
    )
    .bind(format!("tco_{}", random_hex(8)))
    .bind(&agent.tenant_id)
    .bind(&name)
    .bind(json!(ledgers))
    .execute(&mut *tx)
    .await;
    if let Err(e) = res {
        return db_err(e);
    }
    if let Err(e) = tx.commit().await {
        return db_err(e);
    }
    Json(json!({ "companyName": name, "ledgers": ledgers.len() })).into_response()
}

#[derive(Deserialize)]
struct WaitQ {
    wait: Option<u64>,
}

struct Company {
    id: String,
    name: String,
    is_default: bool,
    mapping: TallyMapping,
    sender: Option<String>,
}

/// Invoice as Tally needs it, read fresh at hand-out time.
async fn load_tally_invoice(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: &str,
    invoice_id: &str,
) -> Option<TallyInvoice> {
    #[allow(clippy::type_complexity)]
    let row: Option<(String, Option<String>, chrono::DateTime<chrono::Utc>, Option<String>, Option<String>, f64, f64)> =
        sqlx::query_as(
            r#"SELECT i.id, i.invoice_id, i.created_at,
                      COALESCE(NULLIF(c.company_name,''), c.client_name), c.gst_tax_id,
                      COALESCE(SUM(ii.quantity * ii.price), 0)::float8,
                      COALESCE(SUM(ii.quantity * ii.price * COALESCE(ii.tax_percent,0) / 100), 0)::float8
               FROM invoices i
               LEFT JOIN clients c ON c.id = i.client_id
               LEFT JOIN invoice_items ii ON ii.invoice_id = i.id
               WHERE i.id = $1
               GROUP BY i.id, c.company_name, c.client_name, c.gst_tax_id"#,
        )
        .bind(invoice_id)
        .fetch_optional(&mut **tx)
        .await
        .ok()
        .flatten();
    let (id, number, created, party, gstin, sub, tax) = row?;
    let number = number
        .filter(|n| !n.trim().is_empty())
        .unwrap_or_else(|| id.clone());
    Some(TallyInvoice {
        remote_id: format!("ngensaas:{tenant_id}:{id}"),
        narration: format!("NgenSaaS invoice {number}"),
        number,
        date: created
            .with_timezone(&chrono::FixedOffset::east_opt(5 * 3600 + 1800).expect("IST offset"))
            .date_naive(),
        party: party
            .filter(|p| !p.trim().is_empty())
            .unwrap_or_else(|| "Unknown client".into()),
        party_gstin: gstin,
        subtotal: sub,
        tax,
    })
}

async fn mark_job(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    job_id: &str,
    status: &str,
    error: Option<&str>,
) {
    let _ = sqlx::query(
        r#"UPDATE accounting_sync_outbox SET status = $2, last_error = $3, leased_until = NULL,
                  leased_by = NULL, updated_at = NOW()
           WHERE id = $1"#,
    )
    .bind(job_id)
    .bind(status)
    .bind(error)
    .execute(&mut **tx)
    .await;
}

/// Hand out up to 10 waiting jobs, each leased to this agent for two minutes.
#[allow(clippy::result_large_err)] // axum Response as the error is intentional (Clippy 1.100+ also checks async fns)
async fn lease_once(state: &AppState, agent: &Agent) -> Result<Vec<Value>, Response> {
    let mut tx = tenant_tx(state, &agent.tenant_id)
        .await
        .map_err(|e| e.into_response())?;
    // Jobs whose agent went quiet go back to the queue.
    let _ = sqlx::query(
        r#"UPDATE accounting_sync_outbox SET status = 'pending', leased_until = NULL, leased_by = NULL, updated_at = NOW()
           WHERE provider = $1 AND status = 'processing' AND leased_until < NOW()"#,
    )
    .bind(PROVIDER)
    .execute(&mut *tx)
    .await;
    let companies: Vec<Company> = sqlx::query_as::<_, (String, String, bool, Value, Option<String>)>(
        "SELECT id, company_name, is_default, mapping, sender_agent_id FROM accounting_tally_companies",
    )
    .fetch_all(&mut *tx)
    .await
    .map_err(db_err)?
    .into_iter()
    .map(|(id, name, is_default, mapping, sender)| Company {
        id,
        name,
        is_default,
        mapping: serde_json::from_value(mapping).unwrap_or_default(),
        sender,
    })
    .collect();
    let jobs: Vec<(String, String, Value)> = sqlx::query_as(
        r#"SELECT id, entity_id, COALESCE(payload_json, '{}'::jsonb) FROM accounting_sync_outbox
           WHERE provider = $1 AND status = 'pending' AND entity_type = 'invoice'
             AND (next_retry_at IS NULL OR next_retry_at <= NOW())
           ORDER BY created_at, id
           LIMIT $2
           FOR UPDATE SKIP LOCKED"#,
    )
    .bind(PROVIDER)
    .bind(MAX_JOBS)
    .fetch_all(&mut *tx)
    .await
    .map_err(db_err)?;

    let mut out = Vec::new();
    for (job_id, invoice_id, payload) in jobs {
        let wanted = payload.get("tallyCompanyId").and_then(Value::as_str);
        let company = match wanted {
            Some(w) => companies.iter().find(|c| c.id == w),
            None => companies.iter().find(|c| c.is_default),
        };
        let Some(company) = company else {
            // Nothing to send to yet: leave it waiting, but say why.
            let _ = sqlx::query(
                "UPDATE accounting_sync_outbox SET last_error = $2, next_retry_at = NOW() + INTERVAL '2 minutes' WHERE id = $1",
            )
            .bind(&job_id)
            .bind("No Tally company is set up yet")
            .execute(&mut *tx)
            .await;
            continue;
        };
        // One sender per company, so a voucher is never posted twice from two PCs.
        match &company.sender {
            Some(s) if s != &agent.id => continue,
            Some(_) => {}
            None => {
                let claimed = sqlx::query(
                    "UPDATE accounting_tally_companies SET sender_agent_id = $2 WHERE id = $1 AND sender_agent_id IS NULL",
                )
                .bind(&company.id)
                .bind(&agent.id)
                .execute(&mut *tx)
                .await
                .map(|r| r.rows_affected())
                .unwrap_or(0);
                if claimed == 0 {
                    continue;
                }
            }
        }
        // Already in Tally (an earlier trigger for the same invoice): never post it twice.
        let done: Option<String> = sqlx::query_scalar(
            r#"SELECT remote_id FROM accounting_remote_ids
               WHERE provider = $1 AND entity_type = 'invoice' AND local_id = $2"#,
        )
        .bind(PROVIDER)
        .bind(&invoice_id)
        .fetch_optional(&mut *tx)
        .await
        .ok()
        .flatten();
        if done.is_some() {
            mark_job(&mut tx, &job_id, "delivered", Some("Already in Tally")).await;
            continue;
        }
        let problems = company.mapping.problems();
        if !problems.is_empty() {
            let msg = format!(
                "Tally set-up incomplete for {}: {}",
                company.name,
                problems.join(", ")
            );
            mark_job(&mut tx, &job_id, "dead", Some(&msg)).await;
            continue;
        }
        let Some(inv) = load_tally_invoice(&mut tx, &agent.tenant_id, &invoice_id).await else {
            mark_job(&mut tx, &job_id, "dead", Some("Invoice not found")).await;
            continue;
        };
        let xml = voucher_import_xml(&company.name, &company.mapping, &inv);
        let _ = sqlx::query(
            r#"UPDATE accounting_sync_outbox SET status = 'processing', attempts = attempts + 1,
                      leased_until = NOW() + make_interval(secs => $3), leased_by = $2, updated_at = NOW()
               WHERE id = $1"#,
        )
        .bind(&job_id)
        .bind(&agent.id)
        .bind(LEASE_SECS as f64)
        .execute(&mut *tx)
        .await;
        out.push(json!({
            "jobId": job_id,
            "invoiceId": invoice_id,
            "invoiceNumber": inv.number,
            "companyName": company.name,
            "remoteId": inv.remote_id,
            "xml": xml,
        }));
    }
    tx.commit().await.map_err(db_err)?;
    Ok(out)
}

/// Long poll: waits up to `wait` seconds (max 25) for work.
async fn lease_jobs(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<WaitQ>,
) -> Response {
    let agent = match require_agent(&state, &headers).await {
        Ok(a) => a,
        Err(r) => return r,
    };
    if agent.paused {
        return Json(json!({ "jobs": [], "paused": true })).into_response();
    }
    let deadline = Instant::now() + Duration::from_secs(q.wait.unwrap_or(0).min(25));
    loop {
        match lease_once(&state, &agent).await {
            Ok(jobs) if !jobs.is_empty() => {
                return Json(json!({ "jobs": jobs, "paused": false })).into_response()
            }
            Ok(_) if Instant::now() < deadline => tokio::time::sleep(Duration::from_secs(2)).await,
            Ok(_) => return Json(json!({ "jobs": [], "paused": false })).into_response(),
            Err(r) => return r,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ResultBody {
    /// `posted`: Tally answered (see `reply`). `unreachable`: Tally was closed or busy — the job
    /// waits and is tried again; nothing reached Tally.
    outcome: String,
    #[serde(default)]
    reply: Option<ImportReply>,
    #[serde(default)]
    message: Option<String>,
}

async fn job_result(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(job_id): Path<String>,
    Json(body): Json<ResultBody>,
) -> Response {
    let agent = match require_agent(&state, &headers).await {
        Ok(a) => a,
        Err(r) => return r,
    };
    let mut tx = match tenant_tx(&state, &agent.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let job: Option<(String, String, Option<String>)> = match sqlx::query_as(
        "SELECT entity_id, status, leased_by FROM accounting_sync_outbox WHERE id = $1 AND provider = $2 FOR UPDATE",
    )
    .bind(&job_id)
    .bind(PROVIDER)
    .fetch_optional(&mut *tx)
    .await
    {
        Ok(j) => j,
        Err(e) => return db_err(e),
    };
    let Some((invoice_id, status, leased_by)) = job else {
        return err(StatusCode::NOT_FOUND, "Job not found");
    };
    if status != "processing" || leased_by.as_deref() != Some(agent.id.as_str()) {
        // Lease expired and the job moved on; the agent's journal keeps it from posting twice.
        return err(
            StatusCode::CONFLICT,
            "This job is no longer leased to this PC",
        );
    }
    match body.outcome.as_str() {
        "unreachable" => {
            let msg = body
                .message
                .as_deref()
                .map(|m| clip(m, 500))
                .unwrap_or_else(|| "Tally was not reachable".into());
            let _ = sqlx::query(
                r#"UPDATE accounting_sync_outbox SET status = 'pending', last_error = $2, leased_until = NULL,
                          leased_by = NULL, next_retry_at = NOW() + INTERVAL '1 minute', updated_at = NOW()
                   WHERE id = $1"#,
            )
            .bind(&job_id)
            .bind(&msg)
            .execute(&mut *tx)
            .await;
        }
        "posted" => {
            let reply = body.reply.unwrap_or_default();
            if reply.ok() {
                let remote = reply
                    .last_voucher_id
                    .clone()
                    .unwrap_or_else(|| format!("tally:{job_id}"));
                let _ = sqlx::query(
                    r#"INSERT INTO accounting_remote_ids (id, tenant_id, provider, entity_type, local_id, remote_id, remote_meta)
                       VALUES ($1, $2, $3, 'invoice', $4, $5, $6)
                       ON CONFLICT (tenant_id, provider, entity_type, local_id) DO NOTHING"#,
                )
                .bind(format!("arid_{}", random_hex(8)))
                .bind(&agent.tenant_id)
                .bind(PROVIDER)
                .bind(&invoice_id)
                .bind(&remote)
                .bind(json!({ "agentId": agent.id, "reply": reply }))
                .execute(&mut *tx)
                .await;
                let _ = sqlx::query(
                    r#"UPDATE accounting_sync_outbox SET status = 'delivered', remote_id = $2, last_error = NULL,
                              leased_until = NULL, leased_by = NULL, updated_at = NOW()
                       WHERE id = $1"#,
                )
                .bind(&job_id)
                .bind(&remote)
                .execute(&mut *tx)
                .await;
                let _ = sqlx::query(
                    "UPDATE accounting_sync_settings SET last_sync_at = NOW(), last_sync_status = 'ok', last_sync_error = NULL",
                )
                .execute(&mut *tx)
                .await;
            } else {
                // Tally refused it (missing ledger, locked period, …): no silent retry — the admin
                // fixes the cause and presses Retry.
                let msg = if reply.messages.is_empty() {
                    "Tally did not accept the voucher".to_string()
                } else {
                    clip(&reply.messages.join("; "), 1000)
                };
                mark_job(&mut tx, &job_id, "dead", Some(&msg)).await;
                let _ = sqlx::query(
                    "UPDATE accounting_sync_settings SET last_sync_at = NOW(), last_sync_status = 'error', last_sync_error = $1",
                )
                .bind(&msg)
                .execute(&mut *tx)
                .await;
            }
        }
        _ => {
            return err(
                StatusCode::BAD_REQUEST,
                "outcome must be posted or unreachable",
            )
        }
    }
    if let Err(e) = tx.commit().await {
        return db_err(e);
    }
    Json(json!({ "jobId": job_id, "recorded": true })).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pairing_codes_are_normalised_and_well_formed() {
        let c = new_pairing_code();
        assert_eq!(c.len(), 14);
        assert_eq!(normalize_pairing_code(&c).len(), 12);
        assert!(normalize_pairing_code(&c)
            .bytes()
            .all(|b| PAIRING_ALPHABET.contains(&b)));
        assert_eq!(normalize_pairing_code(" abcd-efgh ijkl "), "ABCDEFGHIJKL");
    }

    #[test]
    fn tokens_round_trip_and_reject_junk() {
        let s = "a".repeat(64);
        let t = make_token("t_1", "agt_0011", &s);
        assert_eq!(
            parse_token(&t),
            Some(("t_1".into(), "agt_0011".into(), s.clone()))
        );
        assert!(parse_token("lta1.t_1.agt_1.short").is_none());
        assert!(parse_token(&format!("lta0.t_1.agt_1.{s}")).is_none());
        assert!(parse_token(&format!("lta1.t_1.usr_1.{s}")).is_none());
        assert!(parse_token("").is_none());
    }

    #[test]
    fn versions_compare_numerically() {
        assert!(version_at_least("0.10.0", "0.9.9"));
        assert!(!version_at_least("0.0.9", "0.1.0"));
        assert!(version_at_least("0.1.0", "0.1.0"));
    }
}
