//! Setup page, served by the service on `127.0.0.1` only.
//!
//! The Start-menu shortcut runs `tally-agent open`, which opens the default browser at
//! `http://127.0.0.1:47321/?t=<token>`. The token (made at install, readable by administrators
//! only) becomes a SameSite=Strict cookie; every API call needs it, and requests whose Host is not
//! this loopback address are refused (no DNS-rebinding from web pages).

use crate::clients::{machine_name, normalize_workspace, Crm, Tally};
use crate::runner::Shared;
use crate::store::{self, Config};
use axum::extract::{Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{Html, IntoResponse, Redirect, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

pub const PORT: u16 = 47321;
const COOKIE: &str = "ngensaas_tally_ui";

#[derive(Clone)]
pub struct Ui {
    pub status: Shared,
    pub token: String,
    /// Set to make the sync loop re-check Tally and the workspace now.
    pub kick: Arc<AtomicBool>,
}

pub fn router(ui: Ui) -> Router {
    Router::new()
        .route("/", get(page))
        .route("/api/status", get(status))
        .route("/api/pair", post(pair))
        .route("/api/tally", post(tally))
        .route("/api/enable", post(enable))
        .route("/api/unpair", post(unpair))
        .with_state(ui)
}

fn bad(status: StatusCode, msg: impl Into<String>) -> Response {
    (status, Json(json!({ "detail": msg.into() }))).into_response()
}

fn host_ok(h: &HeaderMap) -> bool {
    let host = h
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    host == format!("127.0.0.1:{PORT}") || host == format!("localhost:{PORT}")
}

fn cookie_ok(h: &HeaderMap, token: &str) -> bool {
    h.get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .filter_map(|c| c.trim().split_once('='))
        .any(|(k, v)| k == COOKIE && v.len() == token.len() && v == token)
}

fn guard(ui: &Ui, h: &HeaderMap) -> Option<Response> {
    if !host_ok(h) {
        return Some(bad(
            StatusCode::FORBIDDEN,
            "Open this page from the Start menu",
        ));
    }
    if !cookie_ok(h, &ui.token) {
        return Some(bad(
            StatusCode::UNAUTHORIZED,
            "Open this page from the Start menu: NgenSaaS Tally Agent",
        ));
    }
    None
}

#[derive(Deserialize)]
struct PageQ {
    t: Option<String>,
}

async fn page(State(ui): State<Ui>, h: HeaderMap, Query(q): Query<PageQ>) -> Response {
    if !host_ok(&h) {
        return bad(StatusCode::FORBIDDEN, "Open this page from the Start menu");
    }
    if let Some(t) = q.t {
        if t == ui.token {
            let mut r = Redirect::to("/").into_response();
            if let Ok(v) = format!("{COOKIE}={t}; Path=/; HttpOnly; SameSite=Strict").parse() {
                r.headers_mut().insert(header::SET_COOKIE, v);
            }
            return r;
        }
    }
    if !cookie_ok(&h, &ui.token) {
        return Html(LOCKED).into_response();
    }
    let mut r = Html(PAGE).into_response();
    r.headers_mut()
        .insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    r
}

async fn status(State(ui): State<Ui>, h: HeaderMap) -> Response {
    if let Some(r) = guard(&ui, &h) {
        return r;
    }
    let s = ui.status.lock().unwrap_or_else(|p| p.into_inner()).clone();
    Json(s).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PairBody {
    workspace_address: String,
    code: String,
}

async fn pair(State(ui): State<Ui>, h: HeaderMap, Json(b): Json<PairBody>) -> Response {
    if let Some(r) = guard(&ui, &h) {
        return r;
    }
    let base = match normalize_workspace(&b.workspace_address) {
        Ok(a) => a,
        Err(e) => return bad(StatusCode::BAD_REQUEST, e.to_string()),
    };
    // Re-pairing replaces the old credential; tell the workspace to drop the old one first.
    if let Some(old) = store::load_credential() {
        let old_cfg = Config::load();
        let _ = Crm::new(&old_cfg.workspace_address, Some(old))
            .unpair()
            .await;
        store::forget_pairing();
    }
    let paired = match Crm::new(&base, None).pair(&b.code, &machine_name()).await {
        Ok(p) => p,
        Err(e) => return bad(StatusCode::BAD_REQUEST, e.to_string()),
    };
    if let Err(e) = store::save_credential(&paired.token) {
        return bad(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
    }
    let mut cfg = Config::load();
    cfg.workspace_address = base;
    cfg.workspace_name = paired.workspace_name;
    cfg.agent_id = paired.agent_id;
    cfg.enabled = false;
    if let Err(e) = cfg.save() {
        return bad(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
    }
    ui.kick.store(true, Ordering::SeqCst);
    Json(json!({ "paired": true, "workspaceName": cfg.workspace_name })).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TallyBody {
    tally_url: String,
}

async fn tally(State(ui): State<Ui>, h: HeaderMap, Json(b): Json<TallyBody>) -> Response {
    if let Some(r) = guard(&ui, &h) {
        return r;
    }
    let url = b.tally_url.trim().trim_end_matches('/').to_string();
    let local = url.starts_with("http://127.0.0.1:") || url.starts_with("http://localhost:");
    let lan = url.starts_with("http://") && !url.contains('@');
    if !(local || lan) {
        return bad(
            StatusCode::BAD_REQUEST,
            "Use http://127.0.0.1:9000, or the Tally server's address on your network",
        );
    }
    match Tally::new(&url).companies().await {
        Ok(companies) => {
            let mut cfg = Config::load();
            cfg.tally_url = url;
            if let Err(e) = cfg.save() {
                return bad(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
            }
            ui.kick.store(true, Ordering::SeqCst);
            Json(json!({ "ok": true, "companies": companies })).into_response()
        }
        Err(e) => bad(StatusCode::BAD_GATEWAY, e.to_string()),
    }
}

#[derive(Deserialize)]
struct EnableBody {
    enabled: bool,
}

async fn enable(State(ui): State<Ui>, h: HeaderMap, Json(b): Json<EnableBody>) -> Response {
    if let Some(r) = guard(&ui, &h) {
        return r;
    }
    let mut cfg = Config::load();
    if b.enabled {
        if !cfg.paired() {
            return bad(
                StatusCode::BAD_REQUEST,
                "Pair this PC with your workspace first",
            );
        }
        if let Err(e) = Tally::new(&cfg.tally_url).companies().await {
            return bad(StatusCode::BAD_GATEWAY, e.to_string());
        }
    }
    cfg.enabled = b.enabled;
    if let Err(e) = cfg.save() {
        return bad(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
    }
    ui.kick.store(true, Ordering::SeqCst);
    Json(json!({ "enabled": cfg.enabled })).into_response()
}

async fn unpair(State(ui): State<Ui>, h: HeaderMap) -> Response {
    if let Some(r) = guard(&ui, &h) {
        return r;
    }
    crate::unpair_now().await;
    ui.kick.store(true, Ordering::SeqCst);
    Json(json!({ "paired": false })).into_response()
}

const LOCKED: &str = r#"<!doctype html><html lang="en"><meta charset="utf-8"><title>NgenSaaS Tally Agent</title>
<body style="margin:0;background:#0a1f44;color:#fff;font:16px 'Open Sans',Segoe UI,sans-serif;display:grid;place-items:center;height:100vh">
<p>Open this page from the Start menu: <b>NgenSaaS Tally Agent</b>.</p></body></html>"#;

const PAGE: &str = include_str!("setup.html");
