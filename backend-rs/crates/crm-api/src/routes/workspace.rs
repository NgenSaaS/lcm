//! Workspace features the web app already calls but that had no server route (or only a stub):
//! e-mail templates, NPS, team invites, "send via Brevo", invoice share by e-mail and bulk-import
//! rejection files. All tenant data access runs in RLS-enforced tenant transactions (ADR-0002).

use crate::brevo::{self, SendError};
use crate::routes::json_util::flatten_view;
use crate::routes::staff::{ensure_workspace_is, require_staff, rls_error, tenant_tx};
use crate::state::AppState;
use axum::extract::{Path, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use base64::Engine;
use lcm_auth::UserRow;
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/api/email-templates",
            get(list_templates).post(create_template),
        )
        .route(
            "/api/email-templates/{id}",
            put(update_template).delete(delete_template),
        )
        .route("/api/app/nps", post(submit_nps))
        .route("/api/app/invites", get(list_invites).post(create_invite))
        .route("/api/app/invites/{id}", delete(revoke_invite))
        .route("/api/app/invites/activate", post(activate_invite))
        .route("/api/brevo/send", post(brevo_send))
        .route("/api/invoices/{id}/share/brevo", post(share_invoice))
        .route("/api/import-jobs/{id}/rejections", get(import_rejections))
}

// ── helpers ──────────────────────────────────────────────────────────────────────────────────

fn err(status: StatusCode, detail: impl Into<String>) -> Response {
    (status, Json(json!({ "detail": detail.into() }))).into_response()
}

fn internal(context: &str, e: &dyn std::fmt::Display) -> Response {
    tracing::error!(error = %e, context, "workspace request failed");
    err(StatusCode::INTERNAL_SERVER_ERROR, "Request failed")
}

fn is_manager(u: &UserRow) -> bool {
    u.role == "admin" || u.role == "boss" || u.is_super_user || u.is_platform_admin
}

macro_rules! staff {
    ($state:expr, $headers:expr, $jar:expr) => {
        match require_staff(&$state, &$headers, &$jar).await {
            Ok(u) => u,
            Err(e) => return e.into_response(),
        }
    };
}

macro_rules! ttx {
    ($state:expr, $tenant:expr) => {
        match tenant_tx(&$state, $tenant).await {
            Ok(t) => t,
            Err(e) => return e.into_response(),
        }
    };
}

macro_rules! commit {
    ($tx:expr) => {
        if let Err(e) = $tx.commit().await {
            return rls_error(&e).into_response();
        }
    };
}

fn send_error(e: SendError) -> Response {
    err(e.status(), e.detail())
}

fn hash_token(token: &str) -> String {
    hex::encode(Sha256::digest(token.as_bytes()))
}

// ── e-mail templates ─────────────────────────────────────────────────────────────────────────

const MAX_TEMPLATE_BODY: usize = 200 * 1024;

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct Branding {
    company_name: Option<String>,
    accent_color: Option<String>,
    logo_url: Option<String>,
    logo_alt: Option<String>,
    logo_max_width_px: Option<i32>,
    header_tagline: Option<String>,
    footer_note: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TemplateBody {
    id: Option<String>,
    name: Option<String>,
    category: Option<String>,
    subject_template: Option<String>,
    body_html_template: Option<String>,
    is_default: Option<bool>,
    #[serde(default)]
    branding: Option<Branding>,
}

fn valid_client_id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 64
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

fn validate_template(b: &TemplateBody) -> Result<(), String> {
    if b.name.as_deref().map(str::len).unwrap_or(0) > 200 {
        return Err("Template name is too long".into());
    }
    if b.subject_template.as_deref().map(str::len).unwrap_or(0) > 1000 {
        return Err("Subject is too long".into());
    }
    if b.body_html_template.as_deref().map(str::len).unwrap_or(0) > MAX_TEMPLATE_BODY {
        return Err("Template body is too large (max 200 KB)".into());
    }
    if let Some(c) = b.branding.as_ref().and_then(|x| x.accent_color.as_deref()) {
        let ok = c.is_empty()
            || (c.starts_with('#')
                && (c.len() == 4 || c.len() == 7)
                && c[1..].chars().all(|x| x.is_ascii_hexdigit()));
        if !ok {
            return Err("Accent colour must be a hex colour like #2563eb".into());
        }
    }
    if let Some(u) = b.branding.as_ref().and_then(|x| x.logo_url.as_deref()) {
        let ok = u.is_empty()
            || u.starts_with("https://")
            || u.starts_with("http://")
            || u.starts_with("data:image/");
        if !ok {
            return Err("Logo URL must be an http(s) or data:image URL".into());
        }
    }
    Ok(())
}

async fn template_json(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    id: &str,
) -> Result<Option<Value>, sqlx::Error> {
    let row: Option<(String, Value)> =
        sqlx::query_as("SELECT id, data FROM v_email_templates WHERE id = $1")
            .bind(id)
            .fetch_optional(&mut **tx)
            .await?;
    Ok(row.map(|(id, data)| flatten_view(&id, data)))
}

async fn list_templates(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    let rows: Result<Vec<(String, Value)>, _> =
        sqlx::query_as("SELECT id, data FROM v_email_templates ORDER BY created_at, id")
            .fetch_all(&mut *tx)
            .await;
    match rows {
        Ok(r) => Json(
            json!({"items": r.into_iter().map(|(id, d)| flatten_view(&id, d)).collect::<Vec<_>>()}),
        )
        .into_response(),
        Err(e) => internal("list templates", &e),
    }
}

async fn create_template(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(b): Json<TemplateBody>,
) -> Response {
    let user = staff!(state, headers, jar);
    if !is_manager(&user) {
        return err(StatusCode::FORBIDDEN, "Admin only");
    }
    if let Err(m) = validate_template(&b) {
        return err(StatusCode::BAD_REQUEST, m);
    }
    let id =
        b.id.as_deref()
            .map(str::trim)
            .filter(|s| valid_client_id(s))
            .map(str::to_string)
            .unwrap_or_else(|| format!("et_{}", uuid::Uuid::new_v4().simple()));
    let mut tx = ttx!(state, &user.tenant_id);
    if let Err(r) = insert_template(&mut tx, &id, b).await {
        return r;
    }
    let out = template_json(&mut tx, &id).await;
    commit!(tx);
    match out {
        Ok(Some(v)) => (StatusCode::CREATED, Json(v)).into_response(),
        Ok(None) => err(StatusCode::NOT_FOUND, "Template not found"),
        Err(e) => internal("read template", &e),
    }
}

/// Insert a template (clearing the category's previous default when this one is default).
#[allow(clippy::result_large_err)] // axum Response as the error is intentional (Clippy 1.100+ also checks async fns)
async fn insert_template(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    id: &str,
    b: TemplateBody,
) -> Result<(), Response> {
    let Some(category) = b
        .category
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
    else {
        return Err(err(
            StatusCode::BAD_REQUEST,
            "Template category is required",
        ));
    };
    let br = b.branding.unwrap_or_default();
    let is_default = b.is_default.unwrap_or(false);
    if is_default {
        sqlx::query("UPDATE email_templates SET is_default = false, updated_at = NOW() WHERE category_code = $1 AND is_default")
            .bind(&category)
            .execute(&mut **tx)
            .await
            .map_err(|e| internal("clear default", &e))?;
    }
    let res = sqlx::query(
        r#"INSERT INTO email_templates (
             id, tenant_id, name, category_code, subject_template, body_html_template, is_default,
             branding_company_name, branding_accent_color, branding_logo_url, branding_logo_alt,
             branding_logo_max_width_px, branding_header_tagline, branding_footer_note)
           VALUES ($1, current_setting('app.tenant_id', true), $2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)"#,
    )
    .bind(id)
    .bind(b.name.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or("Untitled"))
    .bind(&category)
    .bind(b.subject_template.unwrap_or_default())
    .bind(b.body_html_template.unwrap_or_default())
    .bind(is_default)
    .bind(br.company_name)
    .bind(br.accent_color)
    .bind(br.logo_url)
    .bind(br.logo_alt)
    .bind(br.logo_max_width_px.map(|w| w.clamp(40, 600)))
    .bind(br.header_tagline)
    .bind(br.footer_note)
    .execute(&mut **tx)
    .await;
    if let Err(e) = res {
        if let Some(d) = e.as_database_error() {
            if d.is_unique_violation() {
                return Err(err(
                    StatusCode::CONFLICT,
                    "A template with this id already exists",
                ));
            }
            if d.is_foreign_key_violation() {
                return Err(err(
                    StatusCode::BAD_REQUEST,
                    format!("Unknown template category: {category}"),
                ));
            }
        }
        return Err(internal("insert template", &e));
    }
    Ok(())
}

async fn update_template(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(b): Json<TemplateBody>,
) -> Response {
    let user = staff!(state, headers, jar);
    if !is_manager(&user) {
        return err(StatusCode::FORBIDDEN, "Admin only");
    }
    if let Err(m) = validate_template(&b) {
        return err(StatusCode::BAD_REQUEST, m);
    }
    let mut tx = ttx!(state, &user.tenant_id);
    let current: Option<(Option<String>,)> =
        match sqlx::query_as("SELECT category_code FROM email_templates WHERE id = $1 FOR UPDATE")
            .bind(&id)
            .fetch_optional(&mut *tx)
            .await
        {
            Ok(r) => r,
            Err(e) => return internal("load template", &e),
        };
    let Some((current,)) = current else {
        // PUT creates: the web app shows built-in default templates that may not be stored yet.
        if !valid_client_id(&id) {
            return err(StatusCode::NOT_FOUND, "Template not found");
        }
        if let Err(r) = insert_template(&mut tx, &id, b).await {
            return r;
        }
        let out = template_json(&mut tx, &id).await;
        commit!(tx);
        return match out {
            Ok(Some(v)) => (StatusCode::CREATED, Json(v)).into_response(),
            Ok(None) => err(StatusCode::NOT_FOUND, "Template not found"),
            Err(e) => internal("read template", &e),
        };
    };
    let category = b
        .category
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or(current);
    if b.is_default == Some(true) {
        if let Err(e) = sqlx::query(
            "UPDATE email_templates SET is_default = false, updated_at = NOW() WHERE category_code IS NOT DISTINCT FROM $1 AND id <> $2 AND is_default",
        )
        .bind(&category)
        .bind(&id)
        .execute(&mut *tx)
        .await
        {
            return internal("clear default", &e);
        }
    }
    let br = b.branding.unwrap_or_default();
    let res = sqlx::query(
        r#"UPDATE email_templates SET
             name = COALESCE($2, name),
             category_code = COALESCE($3, category_code),
             subject_template = COALESCE($4, subject_template),
             body_html_template = COALESCE($5, body_html_template),
             is_default = COALESCE($6, is_default),
             branding_company_name = COALESCE($7, branding_company_name),
             branding_accent_color = COALESCE($8, branding_accent_color),
             branding_logo_url = COALESCE($9, branding_logo_url),
             branding_logo_alt = COALESCE($10, branding_logo_alt),
             branding_logo_max_width_px = COALESCE($11, branding_logo_max_width_px),
             branding_header_tagline = COALESCE($12, branding_header_tagline),
             branding_footer_note = COALESCE($13, branding_footer_note),
             updated_at = NOW()
           WHERE id = $1"#,
    )
    .bind(&id)
    .bind(b.name.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(&category)
    .bind(b.subject_template)
    .bind(b.body_html_template)
    .bind(b.is_default)
    .bind(br.company_name)
    .bind(br.accent_color)
    .bind(br.logo_url)
    .bind(br.logo_alt)
    .bind(br.logo_max_width_px.map(|w| w.clamp(40, 600)))
    .bind(br.header_tagline)
    .bind(br.footer_note)
    .execute(&mut *tx)
    .await;
    if let Err(e) = res {
        if e.as_database_error()
            .is_some_and(|d| d.is_foreign_key_violation())
        {
            return err(StatusCode::BAD_REQUEST, "Unknown template category");
        }
        return internal("update template", &e);
    }
    let out = template_json(&mut tx, &id).await;
    commit!(tx);
    match out {
        Ok(Some(v)) => Json(v).into_response(),
        Ok(None) => err(StatusCode::NOT_FOUND, "Template not found"),
        Err(e) => internal("read template", &e),
    }
}

async fn delete_template(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    let user = staff!(state, headers, jar);
    if !is_manager(&user) {
        return err(StatusCode::FORBIDDEN, "Admin only");
    }
    let mut tx = ttx!(state, &user.tenant_id);
    let deleted: Option<(Option<String>, bool)> = match sqlx::query_as(
        "DELETE FROM email_templates WHERE id = $1 RETURNING category_code, is_default",
    )
    .bind(&id)
    .fetch_optional(&mut *tx)
    .await
    {
        Ok(r) => r,
        Err(e) => return internal("delete template", &e),
    };
    let Some((category, was_default)) = deleted else {
        // Idempotent: also covers built-in defaults that were never stored. RLS keeps other
        // tenants' rows invisible, so this cannot reveal or touch them.
        return StatusCode::NO_CONTENT.into_response();
    };
    if was_default {
        // Keep exactly one default per category when others remain.
        let _ = sqlx::query(
            r#"UPDATE email_templates SET is_default = true, updated_at = NOW()
               WHERE id = (SELECT id FROM email_templates WHERE category_code IS NOT DISTINCT FROM $1
                           ORDER BY created_at, id LIMIT 1)"#,
        )
        .bind(&category)
        .execute(&mut *tx)
        .await;
    }
    commit!(tx);
    StatusCode::NO_CONTENT.into_response()
}

// ── NPS ──────────────────────────────────────────────────────────────────────────────────────

#[derive(Deserialize)]
struct NpsBody {
    score: i32,
    comment: Option<String>,
}

async fn submit_nps(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(b): Json<NpsBody>,
) -> Response {
    let user = staff!(state, headers, jar);
    if !(0..=10).contains(&b.score) {
        return err(StatusCode::BAD_REQUEST, "Score must be between 0 and 10");
    }
    let comment = b
        .comment
        .map(|c| c.trim().chars().take(2000).collect::<String>())
        .filter(|c| !c.is_empty());
    let mut tx = ttx!(state, &user.tenant_id);
    let res = sqlx::query(
        "INSERT INTO nps_responses (id, tenant_id, user_id, score, comment) VALUES ($1, current_setting('app.tenant_id', true), $2, $3, $4)",
    )
    .bind(format!("nps_{}", uuid::Uuid::new_v4().simple()))
    .bind(&user.id)
    .bind(b.score)
    .bind(comment)
    .execute(&mut *tx)
    .await;
    if let Err(e) = res {
        return internal("nps", &e);
    }
    commit!(tx);
    (StatusCode::CREATED, Json(json!({"ok": true}))).into_response()
}

// ── team invites ─────────────────────────────────────────────────────────────────────────────

const INVITE_ROLES: &[&str] = &["sales", "pricing", "boss", "admin"];
const INVITE_TTL_DAYS: i64 = 7;

#[derive(Deserialize)]
struct InviteBody {
    email: String,
    role: Option<String>,
    name: Option<String>,
}

fn invite_url(slug: &str, token: &str) -> String {
    let base = std::env::var("APP_PUBLIC_URL")
        .ok()
        .filter(|s| !s.trim().is_empty() && s.contains("localhost"))
        .map(|s| s.trim_end_matches('/').to_string())
        .unwrap_or_else(|| {
            crate::provision::tenant_login_url(slug)
                .trim_end_matches("/login")
                .to_string()
        });
    format!("{base}/activate?token={token}")
}

fn invite_html(workspace: &str, inviter: &str, role: &str, url: &str) -> String {
    let e = |s: &str| {
        s.replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
            .replace('"', "&quot;")
    };
    format!(
        "<div style=\"font-family:system-ui,sans-serif;font-size:14px;color:#1f2937\">\
         <p>{} invited you to join <strong>{}</strong> on Logistics CRM as <strong>{}</strong>.</p>\
         <p><a href=\"{}\" style=\"display:inline-block;background:#2563eb;color:#fff;padding:10px 16px;text-decoration:none\">Accept invitation</a></p>\
         <p style=\"color:#6b7280;font-size:12px\">This link expires in {} days and can be used once. \
         If you did not expect this e-mail you can ignore it.</p></div>",
        e(inviter),
        e(workspace),
        e(role),
        e(url),
        INVITE_TTL_DAYS
    )
}

/// Issue a one-time account-setup link for `email` in `tenant_id` (used when the platform creates a
/// workspace: the new admin chooses their own password instead of receiving one by e-mail).
pub async fn issue_account_setup_link(
    state: &AppState,
    tenant_id: &str,
    email: &str,
    role: &str,
) -> anyhow::Result<String> {
    let token = {
        use rand::RngCore;
        let mut b = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut b);
        hex::encode(b)
    };
    let mut tx = lcm_db::begin_tenant_tx(&state.db, tenant_id).await?;
    let slug: String = sqlx::query_scalar(
        "SELECT slug FROM tenants WHERE id = current_setting('app.tenant_id', true)",
    )
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query("DELETE FROM invites WHERE lower(email) = lower($1) AND accepted_at IS NULL")
        .bind(email)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        r#"INSERT INTO invites (id, tenant_id, email, role, token_hash, expires_at)
           VALUES ($1, current_setting('app.tenant_id', true), $2, $3, $4, NOW() + make_interval(days => $5::int))"#,
    )
    .bind(format!("inv_{}", uuid::Uuid::new_v4().simple()))
    .bind(email.to_lowercase())
    .bind(role)
    .bind(hash_token(&token))
    .bind(INVITE_TTL_DAYS as i32)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(invite_url(&slug, &token))
}

async fn create_invite(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(b): Json<InviteBody>,
) -> Response {
    let user = staff!(state, headers, jar);
    if !is_manager(&user) {
        return err(StatusCode::FORBIDDEN, "Admin only");
    }
    let email = b.email.trim().to_lowercase();
    if !brevo::valid_email(&email) {
        return err(StatusCode::BAD_REQUEST, "Enter a valid e-mail address");
    }
    let role = b.role.as_deref().unwrap_or("sales").trim().to_lowercase();
    if !INVITE_ROLES.contains(&role.as_str()) {
        return err(
            StatusCode::BAD_REQUEST,
            "Role must be sales, pricing, boss or admin",
        );
    }
    if role == "admin" && user.role != "admin" && !user.is_super_user && !user.is_platform_admin {
        return err(StatusCode::FORBIDDEN, "Only admins can invite admins");
    }
    let mut tx = ttx!(state, &user.tenant_id);
    let existing: bool =
        match sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM users WHERE lower(email) = $1)")
            .bind(&email)
            .fetch_one(&mut *tx)
            .await
        {
            Ok(v) => v,
            Err(e) => return internal("check user", &e),
        };
    if existing {
        return err(
            StatusCode::CONFLICT,
            "Someone with this e-mail is already a member of this workspace",
        );
    }
    let (slug, workspace): (String, String) = match sqlx::query_as(
        "SELECT slug, name FROM tenants WHERE id = current_setting('app.tenant_id', true)",
    )
    .fetch_one(&mut *tx)
    .await
    {
        Ok(v) => v,
        Err(e) => return internal("tenant", &e),
    };
    // A new invite replaces any pending one for the same address.
    let _ = sqlx::query("DELETE FROM invites WHERE lower(email) = $1 AND accepted_at IS NULL")
        .bind(&email)
        .execute(&mut *tx)
        .await;
    let token = {
        use rand::RngCore;
        let mut b = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut b);
        hex::encode(b)
    };
    let id = format!("inv_{}", uuid::Uuid::new_v4().simple());
    let expires: chrono::DateTime<chrono::Utc> =
        chrono::Utc::now() + chrono::Duration::days(INVITE_TTL_DAYS);
    if let Err(e) = sqlx::query(
        r#"INSERT INTO invites (id, tenant_id, email, role, token_hash, expires_at, created_by_user_id)
           VALUES ($1, current_setting('app.tenant_id', true), $2, $3, $4, $5, $6)"#,
    )
    .bind(&id)
    .bind(&email)
    .bind(&role)
    .bind(hash_token(&token))
    .bind(expires)
    .bind(&user.id)
    .execute(&mut *tx)
    .await
    {
        return internal("insert invite", &e);
    }
    let _ = sqlx::query(
        r#"INSERT INTO tenant_onboarding (tenant_id, users_invited) VALUES (current_setting('app.tenant_id', true), true)
           ON CONFLICT (tenant_id) DO UPDATE SET users_invited = true, updated_at = NOW()"#,
    )
    .execute(&mut *tx)
    .await;
    let mailer = match brevo::workspace_mailer(&mut tx).await {
        Ok(Some(m)) => Some(m),
        Ok(None) => brevo::platform_mailer(),
        Err(e) => {
            tracing::warn!(error = %e, "workspace Brevo settings unreadable; using platform mailer");
            brevo::platform_mailer()
        }
    };
    commit!(tx);

    let url = invite_url(&slug, &token);
    let inviter = user
        .name
        .clone()
        .filter(|n| !n.trim().is_empty())
        .unwrap_or_else(|| user.email.clone());
    let (email_sent, email_error) = match &mailer {
        Some(m) => {
            let msg = brevo::message(
                m,
                &email,
                &format!("You're invited to {workspace} on Logistics CRM"),
                &invite_html(&workspace, &inviter, &role, &url),
            );
            match brevo::send(m, &msg).await {
                Ok(_) => (true, None),
                Err(e) => (false, Some(e.detail())),
            }
        }
        None => (false, Some("E-mail sending is not configured.".to_string())),
    };
    let _ = b.name;
    (
        StatusCode::CREATED,
        Json(json!({
            "id": id, "email": email, "role": role, "expiresAt": expires,
            "inviteUrl": url, "emailSent": email_sent, "emailError": email_error,
            "emailVia": mailer.as_ref().map(|m| m.source),
        })),
    )
        .into_response()
}

async fn list_invites(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> Response {
    let user = staff!(state, headers, jar);
    if !is_manager(&user) {
        return err(StatusCode::FORBIDDEN, "Admin only");
    }
    let mut tx = ttx!(state, &user.tenant_id);
    let rows: Result<
        Vec<(
            String,
            String,
            String,
            chrono::DateTime<chrono::Utc>,
            chrono::DateTime<chrono::Utc>,
        )>,
        _,
    > = sqlx::query_as(
        r#"SELECT id, email, role, expires_at, created_at FROM invites
               WHERE accepted_at IS NULL ORDER BY created_at DESC LIMIT 200"#,
    )
    .fetch_all(&mut *tx)
    .await;
    match rows {
        Ok(r) => {
            let now = chrono::Utc::now();
            Json(
                json!({"items": r.into_iter().map(|(id, email, role, exp, created)| json!({
                "id": id, "email": email, "role": role, "expiresAt": exp, "createdAt": created,
                "expired": exp < now,
            })).collect::<Vec<_>>()}),
            )
            .into_response()
        }
        Err(e) => internal("list invites", &e),
    }
}

async fn revoke_invite(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    let user = staff!(state, headers, jar);
    if !is_manager(&user) {
        return err(StatusCode::FORBIDDEN, "Admin only");
    }
    let mut tx = ttx!(state, &user.tenant_id);
    let n = match sqlx::query("DELETE FROM invites WHERE id = $1 AND accepted_at IS NULL")
        .bind(&id)
        .execute(&mut *tx)
        .await
    {
        Ok(r) => r.rows_affected(),
        Err(e) => return internal("revoke invite", &e),
    };
    commit!(tx);
    if n == 0 {
        return err(StatusCode::NOT_FOUND, "Invite not found");
    }
    StatusCode::NO_CONTENT.into_response()
}

#[derive(Deserialize)]
struct ActivateBody {
    token: String,
    password: String,
    #[serde(default)]
    name: String,
}

/// Public: accept an invite and create the account. The token is looked up by hash (it is
/// globally unique); everything after that runs inside the invite's tenant with RLS enforced.
async fn activate_invite(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(b): Json<ActivateBody>,
) -> Response {
    let token = b.token.trim();
    if token.len() < 32 || token.len() > 128 {
        return err(StatusCode::BAD_REQUEST, "This invitation link is not valid");
    }
    if let Err(problems) = lcm_auth::password_policy_ok(&b.password) {
        return err(StatusCode::BAD_REQUEST, problems.join(" "));
    }
    let invite: Option<(String, String, String, String, chrono::DateTime<chrono::Utc>, Option<chrono::DateTime<chrono::Utc>>)> =
        match sqlx::query_as(
            "SELECT id, tenant_id, email, role, expires_at, accepted_at FROM invites WHERE token_hash = $1",
        )
        .bind(hash_token(token))
        .fetch_optional(&state.db)
        .await
        {
            Ok(r) => r,
            Err(e) => return internal("invite lookup", &e),
        };
    let Some((invite_id, tenant_id, email, role, expires, accepted)) = invite else {
        return err(StatusCode::BAD_REQUEST, "This invitation link is not valid");
    };
    if accepted.is_some() {
        return err(
            StatusCode::CONFLICT,
            "This invitation has already been used. Sign in instead.",
        );
    }
    if expires < chrono::Utc::now() {
        return err(
            StatusCode::GONE,
            "This invitation has expired. Ask your admin for a new one.",
        );
    }
    // The link must be opened on the invite's own workspace (when a workspace is in the request).
    if let Err(e) = ensure_workspace_is(&state, &headers, &tenant_id).await {
        return e.into_response();
    }
    let hash = match lcm_auth::hash_password(&b.password) {
        Ok(h) => h,
        Err(e) => return internal("hash", &e),
    };
    let mut tx = ttx!(state, &tenant_id);
    // Serialise concurrent activations for the same address in this workspace.
    let _ = sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))")
        .bind(format!("invite:{tenant_id}:{email}"))
        .execute(&mut *tx)
        .await;
    let claimed = match sqlx::query(
        "UPDATE invites SET accepted_at = NOW() WHERE id = $1 AND accepted_at IS NULL",
    )
    .bind(&invite_id)
    .execute(&mut *tx)
    .await
    {
        Ok(r) => r.rows_affected(),
        Err(e) => return internal("claim invite", &e),
    };
    if claimed == 0 {
        return err(
            StatusCode::CONFLICT,
            "This invitation has already been used. Sign in instead.",
        );
    }
    // An account that was created for this person but never signed into (e.g. the admin of a
    // workspace the platform provisioned) is completed here: they choose their own password.
    let existing: Option<(String, String, bool, bool)> = match sqlx::query_as(
        r#"SELECT id, role, COALESCE(must_change_password,false), password_changed_at IS NULL
           FROM users WHERE lower(email) = lower($1)"#,
    )
    .bind(&email)
    .fetch_optional(&mut *tx)
    .await
    {
        Ok(r) => r,
        Err(e) => return internal("user lookup", &e),
    };
    if let Some((existing_id, existing_role, must_change, never_set)) = existing {
        if !(must_change && never_set && existing_role != "client_portal") {
            return err(
                StatusCode::CONFLICT,
                "An account with this e-mail already exists. Sign in instead.",
            );
        }
        if let Err(e) = sqlx::query(
            r#"UPDATE users SET hashed_password = $2, must_change_password = false,
                   password_changed_at = NOW(), name = COALESCE(NULLIF($3, ''), name)
               WHERE id = $1"#,
        )
        .bind(&existing_id)
        .bind(&hash)
        .bind(b.name.trim())
        .execute(&mut *tx)
        .await
        {
            return internal("complete account", &e);
        }
        let slug: String = sqlx::query_scalar(
            "SELECT slug FROM tenants WHERE id = current_setting('app.tenant_id', true)",
        )
        .fetch_one(&mut *tx)
        .await
        .unwrap_or_default();
        commit!(tx);
        tracing::info!(tenant_id = %tenant_id, user_id = %existing_id, "account setup completed via link");
        return Json(json!({"ok": true, "email": email, "loginUrl": crate::provision::tenant_login_url(&slug)}))
            .into_response();
    }
    let name = {
        let n = b.name.trim();
        if n.is_empty() {
            email.split('@').next().unwrap_or("").to_string()
        } else {
            n.chars().take(255).collect()
        }
    };
    let user_id = format!("u_{}", uuid::Uuid::new_v4().simple());
    if let Err(e) = sqlx::query(
        r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, must_change_password,
                              is_super_user, is_platform_admin, password_changed_at, created_at)
           VALUES ($1, current_setting('app.tenant_id', true), $2, $3, $4, $5, false, false, false, NOW(), NOW())"#,
    )
    .bind(&user_id)
    .bind(&email)
    .bind(&name)
    .bind(&role)
    .bind(&hash)
    .execute(&mut *tx)
    .await
    {
        return internal("create user", &e);
    }
    let slug: String = sqlx::query_scalar(
        "SELECT slug FROM tenants WHERE id = current_setting('app.tenant_id', true)",
    )
    .fetch_one(&mut *tx)
    .await
    .unwrap_or_default();
    commit!(tx);
    tracing::info!(tenant_id = %tenant_id, user_id = %user_id, "invite accepted");
    Json(json!({"ok": true, "email": email, "loginUrl": crate::provision::tenant_login_url(&slug)}))
        .into_response()
}

// ── send via Brevo ───────────────────────────────────────────────────────────────────────────

#[derive(Deserialize)]
struct BrevoSendBody {
    payload: Value,
}

async fn brevo_send(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(b): Json<BrevoSendBody>,
) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    let mailer = match brevo::workspace_mailer(&mut tx).await {
        Ok(Some(m)) => m,
        Ok(None) => {
            return send_error(SendError::NotConfigured(
                "Add your Brevo API key and a verified sender in Settings → Brevo first".into(),
            ))
        }
        Err(e) => return err(StatusCode::FAILED_DEPENDENCY, e.to_string()),
    };
    drop(tx);
    let body = match brevo::sanitize_payload(&b.payload, &mailer) {
        Ok(v) => v,
        Err(e) => return send_error(e),
    };
    match brevo::send(&mailer, &body).await {
        Ok(v) => {
            tracing::info!(tenant_id = %user.tenant_id, user_id = %user.id, recipients = body["to"].as_array().map(|a| a.len()).unwrap_or(0), "brevo send");
            Json(v).into_response()
        }
        Err(e) => send_error(e),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ShareInvoiceBody {
    to: Vec<Value>,
    subject: String,
    html_content: String,
    #[serde(default = "yes")]
    attach_invoice_pdf: bool,
    #[serde(default)]
    attach_bl_pdf: bool,
}

fn yes() -> bool {
    true
}

async fn share_invoice(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(b): Json<ShareInvoiceBody>,
) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    let found: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM invoices WHERE id = $1)")
        .bind(&id)
        .fetch_one(&mut *tx)
        .await
        .unwrap_or(false);
    if !found {
        return err(StatusCode::NOT_FOUND, "Invoice not found");
    }
    let mailer = match brevo::workspace_mailer(&mut tx).await {
        Ok(Some(m)) => m,
        Ok(None) => {
            return send_error(SendError::NotConfigured(
                "Add your Brevo API key and a verified sender in Settings → Brevo first".into(),
            ))
        }
        Err(e) => return err(StatusCode::FAILED_DEPENDENCY, e.to_string()),
    };
    drop(tx);
    let mut attachments = Vec::new();
    let mut kinds = Vec::new();
    if b.attach_invoice_pdf {
        kinds.push(lcm_documents::DocKind::Invoice);
    }
    if b.attach_bl_pdf {
        match lcm_documents::transport_kind_for_invoice(&state.db, &id, &user.tenant_id).await {
            Ok(k) => kinds.push(k),
            Err(e) => return internal("transport kind", &e),
        }
    }
    for kind in kinds {
        match lcm_documents::render_document(
            &state.db,
            &id,
            &user.tenant_id,
            kind,
            lcm_documents::DocFormat::Pdf,
            None,
        )
        .await
        {
            Ok((bytes, filename, _)) => attachments.push(json!({
                "name": brevo::safe_filename(&filename),
                "content": base64::engine::general_purpose::STANDARD.encode(bytes),
            })),
            Err(e) => {
                tracing::error!(error = %format!("{e:#}"), invoice_id = %id, "document render failed");
                return err(StatusCode::BAD_GATEWAY, "Could not generate the PDF attachment. Try again, or send without attachments.");
            }
        }
    }
    let payload = json!({
        "to": b.to, "subject": b.subject, "htmlContent": b.html_content, "attachment": attachments,
    });
    let body = match brevo::sanitize_payload(&payload, &mailer) {
        Ok(v) => v,
        Err(e) => return send_error(e),
    };
    match brevo::send(&mailer, &body).await {
        Ok(v) => {
            tracing::info!(tenant_id = %user.tenant_id, invoice_id = %id, attachments = attachments.len(), "invoice shared via brevo");
            Json(v).into_response()
        }
        Err(e) => send_error(e),
    }
}

// ── bulk-import rejections ───────────────────────────────────────────────────────────────────

async fn import_rejections(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    let user = staff!(state, headers, jar);
    let mut tx = ttx!(state, &user.tenant_id);
    let row: Option<(Option<String>, String, i32)> = match sqlx::query_as(
        "SELECT rejection_file_path, file_name, rejected_count FROM bulk_import_jobs WHERE id = $1",
    )
    .bind(&id)
    .fetch_optional(&mut *tx)
    .await
    {
        Ok(r) => r,
        Err(e) => return internal("import job", &e),
    };
    drop(tx);
    let Some((path, file_name, rejected)) = row else {
        return err(StatusCode::NOT_FOUND, "Import job not found");
    };
    let Some(path) = path.filter(|p| !p.is_empty()) else {
        let msg = if rejected > 0 {
            "This import ran before rejected rows were saved; re-run it to get the file"
        } else {
            "No rows were rejected in this import"
        };
        return err(StatusCode::NOT_FOUND, msg);
    };
    // Only serve files from the import upload directory.
    let base =
        std::env::var("BULK_IMPORT_UPLOAD_DIR").unwrap_or_else(|_| "/app/uploads/imports".into());
    let (Ok(base), Ok(file)) = (std::fs::canonicalize(&base), std::fs::canonicalize(&path)) else {
        return err(
            StatusCode::NOT_FOUND,
            "The rejected-rows file is no longer available",
        );
    };
    if !file.starts_with(&base) {
        tracing::error!(path = %path, "rejection file outside upload dir");
        return err(
            StatusCode::NOT_FOUND,
            "The rejected-rows file is no longer available",
        );
    }
    match tokio::fs::read(&file).await {
        Ok(bytes) => {
            let stem = file_name
                .rsplit_once('.')
                .map(|(s, _)| s)
                .unwrap_or(&file_name);
            let name = brevo::safe_filename(&format!("{stem}-rejected.csv"));
            (
                [
                    (header::CONTENT_TYPE, "text/csv; charset=utf-8".to_string()),
                    (
                        header::CONTENT_DISPOSITION,
                        format!("attachment; filename=\"{name}\""),
                    ),
                ],
                bytes,
            )
                .into_response()
        }
        Err(_) => err(
            StatusCode::NOT_FOUND,
            "The rejected-rows file is no longer available",
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn template_validation() {
        let mut b = TemplateBody {
            id: None,
            name: Some("x".into()),
            category: Some("client_email".into()),
            subject_template: None,
            body_html_template: None,
            is_default: None,
            branding: Some(Branding {
                accent_color: Some("#2563eb".into()),
                ..Default::default()
            }),
        };
        assert!(validate_template(&b).is_ok());
        b.branding = Some(Branding {
            accent_color: Some("red;background:url(x)".into()),
            ..Default::default()
        });
        assert!(validate_template(&b).is_err());
        b.branding = Some(Branding {
            logo_url: Some("javascript:alert(1)".into()),
            ..Default::default()
        });
        assert!(validate_template(&b).is_err());
    }

    #[test]
    fn client_ids() {
        assert!(valid_client_id("V1StGXR8_Z5jdHi6B-myT"));
        assert!(!valid_client_id("a b"));
        assert!(!valid_client_id(""));
    }

    #[test]
    fn invite_html_escapes() {
        let h = invite_html(
            "<Acme>",
            "Bob \"B\"",
            "sales",
            "https://x.test/activate?token=a&b",
        );
        assert!(
            h.contains("&lt;Acme&gt;")
                && h.contains("&quot;B&quot;")
                && h.contains("token=a&amp;b")
        );
    }
}
