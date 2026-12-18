//! Accounting connections and exports:
//! - QuickBooks Online and Zoho Books OAuth connect / disconnect (tokens encrypted at rest);
//! - OAuth `state` signing + verification shared with Xero (tenant, provider, expiry, one-time use);
//! - GL CSV export of invoices and a TallyPrime XML import pack (zip).
//!
//! Note: connecting stores credentials only. Pushing invoices to these providers is done by the
//! accounting worker's adapters, which are not implemented for live APIs yet (see PROGRESS.md).

use crate::routes::staff::{require_staff, rls_error, tenant_tx};
use crate::state::AppState;
use axum::extract::{Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Redirect, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use hmac::{Hmac, Mac};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::Sha256;
use std::io::Write;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/api/integrations/accounting/oauth/quickbooks/start",
            get(qbo_start),
        )
        .route(
            "/api/integrations/accounting/oauth/quickbooks/callback",
            get(qbo_callback),
        )
        .route(
            "/api/integrations/accounting/oauth/quickbooks/disconnect",
            post(disconnect),
        )
        .route(
            "/api/integrations/accounting/oauth/zoho/start",
            get(zoho_start),
        )
        .route(
            "/api/integrations/accounting/oauth/zoho/callback",
            get(zoho_callback),
        )
        .route(
            "/api/integrations/accounting/oauth/zoho/disconnect",
            post(disconnect),
        )
        .route("/api/invoices/export/gl.csv", get(gl_csv))
        .route(
            "/api/integrations/accounting/tally/export.zip",
            get(tally_zip),
        )
}

fn err(status: StatusCode, detail: impl Into<String>) -> Response {
    (status, Json(json!({ "detail": detail.into() }))).into_response()
}

fn is_manager(u: &lcm_auth::UserRow) -> bool {
    u.role == "admin" || u.role == "boss" || u.is_super_user || u.is_platform_admin
}

// ── OAuth state ──────────────────────────────────────────────────────────────────────────────

const STATE_TTL_SECS: i64 = 600;

fn mac_hex(secret: &str, msg: &str) -> String {
    let mut m = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).expect("hmac key");
    m.update(msg.as_bytes());
    hex::encode(m.finalize().into_bytes())
}

/// `{tenant}:{provider}:{nonce}:{unix_ts}:{hmac}` — the full HMAC covers everything before it.
pub fn sign_oauth_state(secret: &str, tenant_id: &str, provider: &str) -> String {
    let body = format!(
        "{tenant_id}:{provider}:{}:{}",
        uuid::Uuid::new_v4().simple(),
        chrono::Utc::now().timestamp()
    );
    let sig = mac_hex(secret, &body);
    format!("{body}:{sig}")
}

/// Returns the tenant id when the state is authentic, for this provider and not expired.
pub fn verify_oauth_state(secret: &str, state: &str, provider: &str) -> Option<String> {
    let (body, sig) = state.rsplit_once(':')?;
    let expected = mac_hex(secret, body);
    let same = expected.len() == sig.len()
        && expected
            .bytes()
            .zip(sig.bytes())
            .fold(0u8, |d, (a, b)| d | (a ^ b))
            == 0;
    if !same {
        return None;
    }
    let parts: Vec<&str> = body.split(':').collect();
    if parts.len() != 4 || parts[1] != provider {
        return None;
    }
    let ts: i64 = parts[3].parse().ok()?;
    let age = chrono::Utc::now().timestamp() - ts;
    if !(0..=STATE_TTL_SECS).contains(&age) {
        return None;
    }
    Some(parts[0].to_string())
}

/// Record the state for one-time use (when Redis is available).
pub async fn remember_state(state: &AppState, oauth_state: &str) {
    if let Some(mut redis) = state.redis.clone() {
        let _: Result<(), _> = redis::cmd("SET")
            .arg(format!("crm:oauth:state:{oauth_state}"))
            .arg(1)
            .arg("EX")
            .arg(STATE_TTL_SECS)
            .query_async(&mut redis)
            .await;
    }
}

/// Consume the state: false when Redis says it was already used (or never issued).
pub async fn consume_state(state: &AppState, oauth_state: &str) -> bool {
    match state.redis.clone() {
        Some(mut redis) => {
            let n: Result<i64, _> = redis::cmd("DEL")
                .arg(format!("crm:oauth:state:{oauth_state}"))
                .query_async(&mut redis)
                .await;
            matches!(n, Ok(1))
        }
        None => true, // signature + expiry still apply
    }
}

fn env(k: &str) -> String {
    std::env::var(k).unwrap_or_default().trim().to_string()
}

struct ProviderCfg {
    name: &'static str,
    client_id: String,
    client_secret: String,
    redirect: String,
}

#[allow(clippy::result_large_err)]
fn cfg(name: &'static str, prefix: &str) -> Result<ProviderCfg, Response> {
    let c = ProviderCfg {
        name,
        client_id: env(&format!("{prefix}_CLIENT_ID")),
        client_secret: env(&format!("{prefix}_CLIENT_SECRET")),
        redirect: env(&format!("{prefix}_REDIRECT_URI")),
    };
    if c.client_id.is_empty() || c.client_secret.is_empty() || c.redirect.is_empty() {
        return Err(err(
            StatusCode::FAILED_DEPENDENCY,
            format!("{name} is not configured on this server ({prefix}_CLIENT_ID / _CLIENT_SECRET / _REDIRECT_URI)"),
        ));
    }
    Ok(c)
}

const ZOHO_DCS: &[&str] = &["com", "in", "eu", "com.au", "jp", "ca", "sa", "com.cn"];

async fn start(
    state: AppState,
    jar: CookieJar,
    headers: HeaderMap,
    provider: &'static str,
    dc: Option<String>,
) -> Response {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if !is_manager(&user) {
        return err(
            StatusCode::FORBIDDEN,
            "Only an admin can connect accounting software",
        );
    }
    let (c, url_base, scope) = match provider {
        "quickbooks" => match cfg("QuickBooks", "QBO") {
            Ok(c) => (
                c,
                "https://appcenter.intuit.com/connect/oauth2".to_string(),
                "com.intuit.quickbooks.accounting",
            ),
            Err(r) => return r,
        },
        _ => {
            let dc = dc.unwrap_or_else(|| "in".into());
            if !ZOHO_DCS.contains(&dc.as_str()) {
                return err(StatusCode::BAD_REQUEST, "Unknown Zoho data centre");
            }
            match cfg("Zoho Books", "ZOHO") {
                Ok(c) => (
                    c,
                    format!("https://accounts.zoho.{dc}/oauth/v2/auth"),
                    "ZohoBooks.fullaccess.all",
                ),
                Err(r) => return r,
            }
        }
    };
    let st = sign_oauth_state(&state.auth.jwt_secret, &user.tenant_id, provider);
    remember_state(&state, &st).await;
    let mut url = format!(
        "{url_base}?client_id={}&response_type=code&scope={}&redirect_uri={}&state={}",
        urlencoding::encode(&c.client_id),
        urlencoding::encode(scope),
        urlencoding::encode(&c.redirect),
        urlencoding::encode(&st),
    );
    if provider == "zoho" {
        url.push_str("&access_type=offline&prompt=consent");
    }
    tracing::info!(tenant_id = %user.tenant_id, provider = c.name, "accounting oauth started");
    Json(json!({"url": url, "state": st})).into_response()
}

async fn qbo_start(State(state): State<AppState>, jar: CookieJar, headers: HeaderMap) -> Response {
    start(state, jar, headers, "quickbooks", None).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ZohoStartQ {
    data_center: Option<String>,
}

async fn zoho_start(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Query(q): Query<ZohoStartQ>,
) -> Response {
    start(state, jar, headers, "zoho", q.data_center).await
}

#[derive(Deserialize)]
pub struct CallbackQ {
    code: Option<String>,
    state: Option<String>,
    error: Option<String>,
    #[serde(rename = "realmId")]
    realm_id: Option<String>,
    #[serde(rename = "accounts-server")]
    accounts_server: Option<String>,
    location: Option<String>,
}

fn back(ok: bool, provider: &str) -> Response {
    Redirect::temporary(&format!(
        "/accounting/settings?provider={provider}&connected={}",
        u8::from(ok)
    ))
    .into_response()
}

async fn exchange_code(token_url: &str, c: &ProviderCfg, code: &str) -> Option<Value> {
    let resp = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .ok()?
        .post(token_url)
        .basic_auth(&c.client_id, Some(&c.client_secret))
        .form(&[
            ("grant_type", "authorization_code"),
            ("code", code),
            ("redirect_uri", c.redirect.as_str()),
            ("client_id", c.client_id.as_str()),
            ("client_secret", c.client_secret.as_str()),
        ])
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        tracing::warn!(status = %resp.status(), "oauth token exchange failed");
        return None;
    }
    resp.json::<Value>().await.ok()
}

async fn finish(
    state: &AppState,
    tenant_id: &str,
    provider: &str,
    tokens: &Value,
    realm: Option<&str>,
    dc: Option<&str>,
) -> bool {
    let access = tokens
        .get("access_token")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let refresh = tokens
        .get("refresh_token")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if access.is_empty() {
        return false;
    }
    let Ok(mut tx) = tenant_tx(state, tenant_id).await else {
        return false;
    };
    let res = sqlx::query(
        r#"INSERT INTO accounting_sync_settings
             (tenant_id, provider, enabled, realm_id, data_center, access_token_encrypted, refresh_token_encrypted)
           VALUES (current_setting('app.tenant_id', true), $1, true, $2, $3, $4, $5)
           ON CONFLICT (tenant_id) DO UPDATE SET provider = EXCLUDED.provider, enabled = true,
             realm_id = EXCLUDED.realm_id, data_center = EXCLUDED.data_center, org_id = NULL,
             access_token_encrypted = EXCLUDED.access_token_encrypted,
             refresh_token_encrypted = EXCLUDED.refresh_token_encrypted, updated_at = NOW()"#,
    )
    .bind(provider)
    .bind(realm)
    .bind(dc)
    .bind(lcm_auth::encrypt_secret(access))
    .bind((!refresh.is_empty()).then(|| lcm_auth::encrypt_secret(refresh)))
    .execute(&mut *tx)
    .await;
    res.is_ok() && tx.commit().await.is_ok()
}

async fn callback(state: &AppState, q: CallbackQ, provider: &'static str) -> Response {
    let label = if provider == "quickbooks" {
        "quickbooks"
    } else {
        "zoho_books"
    };
    if q.error.is_some() {
        return back(false, label);
    }
    let (Some(code), Some(st)) = (q.code, q.state) else {
        return back(false, label);
    };
    let Some(tenant_id) = verify_oauth_state(&state.auth.jwt_secret, &st, provider) else {
        tracing::warn!(provider, "oauth callback with invalid or expired state");
        return back(false, label);
    };
    if !consume_state(state, &st).await {
        tracing::warn!(provider, "oauth state replayed");
        return back(false, label);
    }
    let (ok, realm, dc) = if provider == "quickbooks" {
        let Ok(c) = cfg("QuickBooks", "QBO") else {
            return back(false, label);
        };
        let url = std::env::var("QBO_TOKEN_URL")
            .unwrap_or_else(|_| "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer".into());
        let tokens = exchange_code(&url, &c, &code).await;
        (tokens, q.realm_id, None)
    } else {
        let Ok(c) = cfg("Zoho Books", "ZOHO") else {
            return back(false, label);
        };
        // Zoho tells us which accounts server issued the code; only accept Zoho's own hosts.
        let server = q
            .accounts_server
            .filter(|s| {
                reqwest::Url::parse(s).ok().is_some_and(|u| {
                    u.scheme() == "https"
                        && u.host_str().is_some_and(|h| {
                            h.starts_with("accounts.zoho.") || h == "accounts.zoho.com"
                        })
                })
            })
            .unwrap_or_else(|| "https://accounts.zoho.in".into());
        let url =
            std::env::var("ZOHO_TOKEN_URL").unwrap_or_else(|_| format!("{server}/oauth/v2/token"));
        let tokens = exchange_code(&url, &c, &code).await;
        (tokens, None, q.location)
    };
    let Some(tokens) = ok else {
        return back(false, label);
    };
    let stored = finish(
        state,
        &tenant_id,
        label,
        &tokens,
        realm.as_deref(),
        dc.as_deref(),
    )
    .await;
    tracing::info!(tenant_id = %tenant_id, provider = label, ok = stored, "accounting connected");
    back(stored, label)
}

async fn qbo_callback(State(state): State<AppState>, Query(q): Query<CallbackQ>) -> Response {
    callback(&state, q, "quickbooks").await
}

async fn zoho_callback(State(state): State<AppState>, Query(q): Query<CallbackQ>) -> Response {
    callback(&state, q, "zoho").await
}

async fn disconnect(State(state): State<AppState>, jar: CookieJar, headers: HeaderMap) -> Response {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if !is_manager(&user) {
        return err(
            StatusCode::FORBIDDEN,
            "Only an admin can disconnect accounting software",
        );
    }
    let mut tx = match tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let res = sqlx::query(
        r#"UPDATE accounting_sync_settings SET enabled = false, realm_id = NULL, org_id = NULL,
             access_token_encrypted = NULL, refresh_token_encrypted = NULL, updated_at = NOW()"#,
    )
    .execute(&mut *tx)
    .await;
    if let Err(e) = res {
        tracing::error!(error = %e, "disconnect");
        return err(StatusCode::INTERNAL_SERVER_ERROR, "Request failed");
    }
    if let Err(e) = tx.commit().await {
        return rls_error(&e).into_response();
    }
    Json(json!({"ok": true})).into_response()
}

// ── exports ──────────────────────────────────────────────────────────────────────────────────

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportQ {
    paid: Option<String>,
    date_from: Option<String>,
    date_to: Option<String>,
}

#[derive(Debug, Clone)]
pub struct InvRow {
    pub number: String,
    pub date: chrono::NaiveDate,
    pub client: String,
    pub client_gstin: Option<String>,
    pub currency: String,
    pub subtotal: f64,
    pub tax: f64,
    pub total: f64,
    pub status: String,
}

#[allow(clippy::result_large_err)]
fn parse_date(s: Option<&str>) -> Result<Option<chrono::NaiveDate>, Response> {
    match s.map(str::trim).filter(|x| !x.is_empty()) {
        None => Ok(None),
        Some(x) => chrono::NaiveDate::parse_from_str(x, "%Y-%m-%d")
            .map(Some)
            .map_err(|_| err(StatusCode::BAD_REQUEST, "Dates must be YYYY-MM-DD")),
    }
}

#[allow(clippy::result_large_err)] // axum Response as the error is intentional (Clippy 1.100+ also checks async fns)
async fn load_invoices(
    state: &AppState,
    tenant: &str,
    q: &ExportQ,
) -> Result<Vec<InvRow>, Response> {
    let from = parse_date(q.date_from.as_deref())?;
    let to = parse_date(q.date_to.as_deref())?;
    let paid = match q.paid.as_deref().unwrap_or("all") {
        p @ ("all" | "paid" | "unpaid") => p.to_string(),
        _ => {
            return Err(err(
                StatusCode::BAD_REQUEST,
                "paid must be all, paid or unpaid",
            ))
        }
    };
    let mut tx = tenant_tx(state, tenant)
        .await
        .map_err(|e| e.into_response())?;
    #[allow(clippy::type_complexity)]
    let rows: Vec<(String, Option<String>, chrono::DateTime<chrono::Utc>, Option<String>, Option<String>, Option<String>, Option<String>, f64, f64, f64, f64, Option<String>)> =
        sqlx::query_as(
            r#"SELECT i.id, i.invoice_id, i.created_at, i.due_date,
                      COALESCE(c.company_name, c.client_name), c.gst_tax_id, i.currency_code,
                      COALESCE(SUM(ii.quantity * ii.price), 0)::float8,
                      COALESCE(SUM(ii.quantity * ii.price * COALESCE(ii.tax_percent,0) / 100), 0)::float8,
                      COALESCE(i.paid_amount, 0)::float8, COALESCE(i.due_amount, 0)::float8,
                      i.payment_status_code
               FROM invoices i
               LEFT JOIN clients c ON c.id = i.client_id
               LEFT JOIN invoice_items ii ON ii.invoice_id = i.id
               WHERE ($1::date IS NULL OR i.created_at::date >= $1)
                 AND ($2::date IS NULL OR i.created_at::date <= $2)
                 AND ($3 = 'all' OR ($3 = 'paid') = (i.payment_status_code = 'Paid'))
               GROUP BY i.id, c.company_name, c.client_name, c.gst_tax_id
               ORDER BY i.created_at, i.id
               LIMIT 50000"#,
        )
        .bind(from)
        .bind(to)
        .bind(&paid)
        .fetch_all(&mut *tx)
        .await
        .map_err(|e| {
            tracing::error!(error = %e, "invoice export query");
            err(StatusCode::INTERNAL_SERVER_ERROR, "Export failed")
        })?;
    Ok(rows
        .into_iter()
        .map(
            |(id, num, created, _due_date, client, gstin, cur, sub, tax, _paid, _due, status)| {
                let r2 = |x: f64| (x * 100.0).round() / 100.0;
                InvRow {
                    number: num.filter(|n| !n.is_empty()).unwrap_or(id),
                    date: created.date_naive(),
                    client: client.unwrap_or_else(|| "Unknown client".into()),
                    client_gstin: gstin,
                    currency: cur.unwrap_or_else(|| "INR".into()),
                    subtotal: r2(sub),
                    tax: r2(tax),
                    total: r2(sub + tax),
                    status: status.unwrap_or_else(|| "Pending".into()),
                }
            },
        )
        .collect())
}

/// CSV cell: quoted, formula-injection safe.
fn cell(s: &str) -> String {
    let s = if s.starts_with(['=', '+', '-', '@', '\t', '\r']) {
        format!("'{s}")
    } else {
        s.to_string()
    };
    format!("\"{}\"", s.replace('"', "\"\""))
}

pub fn gl_csv_text(rows: &[InvRow], sales: &str, ar: &str, tax_account: &str) -> String {
    let mut out = String::from("\u{feff}");
    out.push_str("Date,Invoice,Customer,Account,Debit,Credit,Currency,Status\r\n");
    let num = |x: f64| format!("{x:.2}");
    for r in rows {
        let d = r.date.format("%Y-%m-%d").to_string();
        let line = |acct: &str, dr: f64, cr: f64| {
            [
                cell(&d),
                cell(&r.number),
                cell(&r.client),
                cell(acct),
                num(dr),
                num(cr),
                cell(&r.currency),
                cell(&r.status),
            ]
            .join(",")
        };
        out.push_str(&line(ar, r.total, 0.0));
        out.push_str("\r\n");
        out.push_str(&line(sales, 0.0, r.subtotal));
        out.push_str("\r\n");
        if r.tax > 0.0 {
            out.push_str(&line(tax_account, 0.0, r.tax));
            out.push_str("\r\n");
        }
    }
    out
}

async fn mappings(state: &AppState, tenant: &str) -> (String, String, String) {
    let m: Option<Value> = match tenant_tx(state, tenant).await {
        Ok(mut tx) => sqlx::query_scalar("SELECT account_mappings FROM accounting_sync_settings")
            .fetch_optional(&mut *tx)
            .await
            .ok()
            .flatten()
            .flatten(),
        Err(_) => None,
    };
    let g = |k: &str, d: &str| {
        m.as_ref()
            .and_then(|v| v.get(k))
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(d)
            .to_string()
    };
    (
        g("salesAccount", "Sales"),
        g("arAccount", "Accounts Receivable"),
        g("taxAccount", "Output Tax"),
    )
}

async fn gl_csv(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Query(q): Query<ExportQ>,
) -> Response {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let rows = match load_invoices(&state, &user.tenant_id, &q).await {
        Ok(r) => r,
        Err(r) => return r,
    };
    let (sales, ar, tax) = mappings(&state, &user.tenant_id).await;
    (
        [
            (header::CONTENT_TYPE, "text/csv; charset=utf-8".to_string()),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=\"invoices-gl.csv\"".to_string(),
            ),
        ],
        gl_csv_text(&rows, &sales, &ar, &tax),
    )
        .into_response()
}

fn x(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

/// TallyPrime import XML: party ledgers (masters) and sales vouchers.
pub fn tally_xml(rows: &[InvRow], sales: &str, tax_account: &str) -> (String, String) {
    let mut parties: Vec<(&str, Option<&str>)> = Vec::new();
    for r in rows {
        if !parties.iter().any(|(p, _)| *p == r.client) {
            parties.push((&r.client, r.client_gstin.as_deref()));
        }
    }
    let ledgers: String = parties
        .iter()
        .map(|(p, gst)| {
            format!(
                "<TALLYMESSAGE xmlns:UDF=\"TallyUDF\"><LEDGER NAME=\"{n}\" ACTION=\"Create\"><NAME.LIST><NAME>{n}</NAME></NAME.LIST>\
                 <PARENT>Sundry Debtors</PARENT><ISBILLWISEON>Yes</ISBILLWISEON>{g}</LEDGER></TALLYMESSAGE>",
                n = x(p),
                g = gst.map(|g| format!("<PARTYGSTIN>{}</PARTYGSTIN>", x(g))).unwrap_or_default()
            )
        })
        .collect();
    let vouchers: String = rows
        .iter()
        .map(|r| {
            let tax = if r.tax > 0.0 {
                format!(
                    "<ALLLEDGERENTRIES.LIST><LEDGERNAME>{}</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>{:.2}</AMOUNT></ALLLEDGERENTRIES.LIST>",
                    x(tax_account),
                    r.tax
                )
            } else {
                String::new()
            };
            format!(
                "<TALLYMESSAGE xmlns:UDF=\"TallyUDF\"><VOUCHER VCHTYPE=\"Sales\" ACTION=\"Create\">\
                 <DATE>{date}</DATE><VOUCHERTYPENAME>Sales</VOUCHERTYPENAME><VOUCHERNUMBER>{num}</VOUCHERNUMBER>\
                 <REFERENCE>{num}</REFERENCE><PARTYLEDGERNAME>{party}</PARTYLEDGERNAME><PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>\
                 <ALLLEDGERENTRIES.LIST><LEDGERNAME>{party}</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-{total:.2}</AMOUNT>\
                 <BILLALLOCATIONS.LIST><NAME>{num}</NAME><BILLTYPE>New Ref</BILLTYPE><AMOUNT>-{total:.2}</AMOUNT></BILLALLOCATIONS.LIST></ALLLEDGERENTRIES.LIST>\
                 <ALLLEDGERENTRIES.LIST><LEDGERNAME>{sales}</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>{sub:.2}</AMOUNT></ALLLEDGERENTRIES.LIST>\
                 {tax}</VOUCHER></TALLYMESSAGE>",
                date = r.date.format("%Y%m%d"),
                num = x(&r.number),
                party = x(&r.client),
                total = r.total,
                sales = x(sales),
                sub = r.subtotal,
                tax = tax,
            )
        })
        .collect();
    let wrap = |report: &str, body: &str| {
        format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>\
             <BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>{report}</REPORTNAME></REQUESTDESC><REQUESTDATA>{body}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>\n"
        )
    };
    (wrap("All Masters", &ledgers), wrap("Vouchers", &vouchers))
}

async fn tally_zip(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Query(q): Query<ExportQ>,
) -> Response {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let rows = match load_invoices(&state, &user.tenant_id, &q).await {
        Ok(r) => r,
        Err(r) => return r,
    };
    let (sales, _ar, tax) = mappings(&state, &user.tenant_id).await;
    let (masters, vouchers) = tally_xml(&rows, &sales, &tax);
    let mut buf = std::io::Cursor::new(Vec::new());
    {
        let mut zip = zip::ZipWriter::new(&mut buf);
        let opts = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        let readme = format!(
            "TallyPrime import pack ({} invoices)\r\n\r\n1. Gateway of Tally > Import > Masters > 1-masters.xml (creates customer ledgers under Sundry Debtors).\r\n\
             2. Make sure ledgers \"{sales}\" and \"{tax}\" exist (Sales Accounts / Duties & Taxes).\r\n\
             3. Gateway of Tally > Import > Transactions > 2-sales-vouchers.xml.\r\n",
            rows.len()
        );
        for (name, body) in [
            ("1-masters.xml", masters),
            ("2-sales-vouchers.xml", vouchers),
            ("README.txt", readme),
        ] {
            if zip.start_file(name, opts).is_err() || zip.write_all(body.as_bytes()).is_err() {
                return err(StatusCode::INTERNAL_SERVER_ERROR, "Export failed");
            }
        }
        if zip.finish().is_err() {
            return err(StatusCode::INTERNAL_SERVER_ERROR, "Export failed");
        }
    }
    (
        [
            (header::CONTENT_TYPE, "application/zip".to_string()),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=\"tally-export.zip\"".to_string(),
            ),
        ],
        buf.into_inner(),
    )
        .into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn oauth_state_roundtrip_and_tamper() {
        let s = sign_oauth_state("k", "t_1", "quickbooks");
        assert_eq!(
            verify_oauth_state("k", &s, "quickbooks").as_deref(),
            Some("t_1")
        );
        assert!(
            verify_oauth_state("k", &s, "zoho").is_none(),
            "provider bound"
        );
        assert!(
            verify_oauth_state("other", &s, "quickbooks").is_none(),
            "secret bound"
        );
        let forged = s.replacen("t_1", "t_victim", 1);
        assert!(
            verify_oauth_state("k", &forged, "quickbooks").is_none(),
            "tenant cannot be swapped"
        );
        let old = format!("t_1:quickbooks:n:{}", chrono::Utc::now().timestamp() - 3600);
        let old = format!("{old}:{}", mac_hex("k", &old));
        assert!(
            verify_oauth_state("k", &old, "quickbooks").is_none(),
            "expires"
        );
    }

    fn row(client: &str, tax: f64) -> InvRow {
        InvRow {
            number: "INV-1".into(),
            date: chrono::NaiveDate::from_ymd_opt(2026, 11, 2).unwrap(),
            client: client.into(),
            client_gstin: Some("27AAAPL1234C1ZV".into()),
            currency: "INR".into(),
            subtotal: 1000.0,
            tax,
            total: 1000.0 + tax,
            status: "Unpaid".into(),
        }
    }

    #[test]
    fn gl_csv_balances_and_is_injection_safe() {
        let csv = gl_csv_text(&[row("=cmd()", 180.0)], "Sales", "AR", "GST");
        let lines: Vec<&str> = csv
            .trim_start_matches('\u{feff}')
            .trim()
            .split("\r\n")
            .collect();
        assert_eq!(lines.len(), 4);
        assert!(lines[1].contains("\"'=cmd()\"") && lines[1].contains("1180.00,0.00"));
        assert!(lines[2].contains("0.00,1000.00") && lines[3].contains("0.00,180.00"));
    }

    #[test]
    fn tally_xml_escapes_and_balances() {
        let (m, v) = tally_xml(
            &[row("A & B <Ltd>", 180.0), row("A & B <Ltd>", 0.0)],
            "Sales",
            "GST",
        );
        assert_eq!(m.matches("<LEDGER ").count(), 1, "one ledger per party");
        assert!(m.contains("A &amp; B &lt;Ltd&gt;") && !v.contains("<Ltd>"));
        assert!(v.contains("<AMOUNT>-1180.00</AMOUNT>") && v.contains("<DATE>20261102</DATE>"));
    }
}
