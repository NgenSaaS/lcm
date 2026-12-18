//! Postgres + FakeLlm Axum tests for document ingest (skip without DATABASE_URL / schema).
#![allow(clippy::too_many_lines)]

use crate::middleware_layer::CsrfLayer;
use crate::state::AppState;
use axum::body::Body;
use axum::http::{Request, StatusCode};
use axum::Router;
use http_body_util::BodyExt;
use lcm_auth::create_access_token;
use lcm_doc_extract::uploads_root;
use serde_json::{json, Value};
use sqlx::PgPool;
use std::io::{Cursor, Write};
use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::Duration;
use tokio::sync::Mutex;
use tower::ServiceExt;
use tower_http::limit::RequestBodyLimitLayer;
use uuid::Uuid;
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

const TINY_PDF: &[u8] = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n";
const LLM_KEY: &str = "sk-test-should-not-leak-in-json";

static ENV: OnceLock<Mutex<()>> = OnceLock::new();

fn env_lock() -> &'static Mutex<()> {
    ENV.get_or_init(|| Mutex::new(()))
}

fn tiny_png() -> Vec<u8> {
    // 1x1 PNG
    let b64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    use base64::Engine;
    base64::engine::general_purpose::STANDARD
        .decode(b64)
        .unwrap()
}

async fn pool_or_skip() -> Option<PgPool> {
    let url = std::env::var("DATABASE_URL")
        .ok()
        .filter(|s| !s.is_empty())?;
    let pool = sqlx::PgPool::connect(&url).await.ok()?;
    let ready: bool =
        sqlx::query_scalar("SELECT to_regclass('public.doc_extract_files') IS NOT NULL")
            .fetch_one(&pool)
            .await
            .unwrap_or(false);
    if ready {
        Some(pool)
    } else {
        None
    }
}

#[allow(dead_code)]
struct Ctx {
    pool: PgPool,
    tenant_a: String,
    tenant_b: String,
    staff_a: String,
    staff_b: String,
    portal_a: String,
    pricing_a: String,
    client_a: String,
    token_a: String,
    token_b: String,
    token_portal: String,
    token_pricing: String,
    upload_dir: PathBuf,
}

async fn seed(pool: &PgPool, upload_dir: &std::path::Path, state: &AppState) -> Ctx {
    let tag = &Uuid::new_v4().simple().to_string()[..12];
    let tenant_a = format!("t_dxa_{tag}");
    let tenant_b = format!("t_dxb_{tag}");
    for (id, slug) in [
        (&tenant_a, format!("dxa-{tag}")),
        (&tenant_b, format!("dxb-{tag}")),
    ] {
        sqlx::query("INSERT INTO tenants (id, slug, name, created_at) VALUES ($1,$2,$3,NOW())")
            .bind(id)
            .bind(&slug)
            .bind(format!("DX {slug}"))
            .execute(pool)
            .await
            .expect("tenant");
    }
    let staff_a = format!("u_dxs_{tag}");
    let staff_b = format!("u_dxt_{tag}");
    let portal_a = format!("u_dxp_{tag}");
    let pricing_a = format!("u_dxr_{tag}");
    let hash = "test-hash";
    for (id, tid, email, role) in [
        (&staff_a, &tenant_a, format!("sales-{tag}@dx.test"), "sales"),
        (
            &staff_b,
            &tenant_b,
            format!("sales-b-{tag}@dx.test"),
            "sales",
        ),
        (
            &portal_a,
            &tenant_a,
            format!("portal-{tag}@dx.test"),
            "client_portal",
        ),
        (
            &pricing_a,
            &tenant_a,
            format!("pricing-{tag}@dx.test"),
            "pricing",
        ),
    ] {
        sqlx::query(
            r#"INSERT INTO users (id, tenant_id, email, name, role, hashed_password, is_super_user, is_platform_admin, must_change_password, created_at)
               VALUES ($1,$2,$3,$4,$5,$6,false,false,false,NOW())"#,
        )
        .bind(id)
        .bind(tid)
        .bind(&email)
        .bind(role)
        .bind(role)
        .bind(hash)
        .execute(pool)
        .await
        .expect("user");
    }
    let client_a = format!("c_dx_{tag}");
    sqlx::query(
        r#"INSERT INTO clients (id, tenant_id, client_name, company_name, email, phone, status, created_at)
           VALUES ($1,$2,'DX Client','DX Co','dx@test.example','+10000000000','Active',NOW())"#,
    )
    .bind(&client_a)
    .bind(&tenant_a)
    .execute(pool)
    .await
    .expect("client");

    Ctx {
        token_a: create_access_token(&state.auth, &staff_a, Some(&tenant_a)).unwrap(),
        token_b: create_access_token(&state.auth, &staff_b, Some(&tenant_b)).unwrap(),
        token_portal: create_access_token(&state.auth, &portal_a, Some(&tenant_a)).unwrap(),
        token_pricing: create_access_token(&state.auth, &pricing_a, Some(&tenant_a)).unwrap(),
        pool: pool.clone(),
        tenant_a,
        tenant_b,
        staff_a,
        staff_b,
        portal_a,
        pricing_a,
        client_a,
        upload_dir: upload_dir.to_path_buf(),
    }
}

fn install_env(upload_dir: &std::path::Path) {
    std::env::set_var("DOC_EXTRACT_UPLOAD_DIR", upload_dir);
    std::env::set_var("DOC_EXTRACT_FAKE_LLM", "true");
    std::env::set_var("DOC_EXTRACT_TEXT_DENSITY_MIN", "0");
    std::env::set_var("DOC_EXTRACT_MAX_UNCOMPRESSED_BYTES", "2048");
    std::env::set_var("DOC_EXTRACT_MAX_ZIP_ENTRIES", "8");
    std::env::set_var("INBOUND_LLM_API_KEY", LLM_KEY);
    std::env::set_var("INBOUND_LLM_ENABLED", "false");
    std::env::remove_var("DOC_EXTRACT_FAKE_LLM_ERROR");
}

fn app(state: AppState) -> Router {
    crate::routes::doc_extract::router()
        .layer(CsrfLayer)
        .with_state(state)
}

fn multipart(files: &[(&str, &[u8])]) -> (String, Vec<u8>) {
    let boundary = "----dxBoundary7MA4YWxkTrZu0gW";
    let mut body = Vec::new();
    for (filename, bytes) in files {
        let part_ct = guess_upload_ct(filename);
        body.extend_from_slice(
            format!(
                "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{filename}\"\r\nContent-Type: {part_ct}\r\n\r\n"
            )
            .as_bytes(),
        );
        body.extend_from_slice(bytes);
        body.extend_from_slice(b"\r\n");
    }
    body.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());
    (format!("multipart/form-data; boundary={boundary}"), body)
}

fn guess_upload_ct(name: &str) -> &'static str {
    let l = name.to_lowercase();
    if l.ends_with(".png") {
        "image/png"
    } else if l.ends_with(".pdf") {
        "application/pdf"
    } else if l.ends_with(".zip") {
        "application/zip"
    } else if l.ends_with(".jpg") || l.ends_with(".jpeg") {
        "image/jpeg"
    } else if l.ends_with(".webp") {
        "image/webp"
    } else {
        "application/octet-stream"
    }
}

fn zip_named(name: &str, payload: &[u8]) -> Vec<u8> {
    let mut buf = Cursor::new(Vec::new());
    {
        let mut w = ZipWriter::new(&mut buf);
        w.start_file(name, SimpleFileOptions::default()).unwrap();
        w.write_all(payload).unwrap();
        w.finish().unwrap();
    }
    buf.into_inner()
}

fn zip_two_pdfs() -> Vec<u8> {
    let mut buf = Cursor::new(Vec::new());
    {
        let mut w = ZipWriter::new(&mut buf);
        w.start_file("a.pdf", SimpleFileOptions::default()).unwrap();
        w.write_all(TINY_PDF).unwrap();
        w.start_file("b.pdf", SimpleFileOptions::default()).unwrap();
        w.write_all(TINY_PDF).unwrap();
        w.finish().unwrap();
    }
    buf.into_inner()
}

async fn send(app: Router, req: Request<Body>) -> (StatusCode, Vec<u8>, Option<String>) {
    let res = app.oneshot(req).await.unwrap();
    let status = res.status();
    let ct = res
        .headers()
        .get(axum::http::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    (status, bytes.to_vec(), ct)
}

fn json_of(bytes: &[u8]) -> Value {
    serde_json::from_slice(bytes)
        .unwrap_or_else(|_| json!({ "_raw": String::from_utf8_lossy(bytes) }))
}

fn assert_no_key_leak(bytes: &[u8]) {
    let s = String::from_utf8_lossy(bytes);
    assert!(!s.contains(LLM_KEY), "response leaked LLM key");
    assert!(
        !s.contains("INBOUND_LLM_API_KEY"),
        "response leaked env name"
    );
}

fn auth_post(uri: &str, token: &str, ct: &str, body: Vec<u8>) -> Request<Body> {
    Request::builder()
        .method("POST")
        .uri(uri)
        .header("authorization", format!("Bearer {token}"))
        .header("content-type", ct)
        .body(Body::from(body))
        .unwrap()
}

fn auth_get(uri: &str, token: &str) -> Request<Body> {
    Request::builder()
        .method("GET")
        .uri(uri)
        .header("authorization", format!("Bearer {token}"))
        .body(Body::empty())
        .unwrap()
}

fn auth_json(uri: &str, token: &str, body: Value) -> Request<Body> {
    Request::builder()
        .method("POST")
        .uri(uri)
        .header("authorization", format!("Bearer {token}"))
        .header("content-type", "application/json")
        .body(Body::from(body.to_string()))
        .unwrap()
}

async fn enquiry_count(pool: &PgPool, tenant: &str) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM enquiries WHERE tenant_id = $1")
        .bind(tenant)
        .fetch_one(pool)
        .await
        .unwrap_or(0)
}

async fn job_count(pool: &PgPool, tenant: &str) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM doc_extract_jobs WHERE tenant_id = $1")
        .bind(tenant)
        .fetch_one(pool)
        .await
        .unwrap_or(0)
}

async fn wait_status(app: &Router, token: &str, job_id: &str, want: &str) -> Value {
    let uri = format!("/api/doc-extract/jobs/{job_id}");
    for _ in 0..50 {
        let (st, bytes, _) = send(app.clone(), auth_get(&uri, token)).await;
        if st.is_success() {
            let v = json_of(&bytes);
            if v["status"].as_str() == Some(want) || v["status"].as_str() == Some("failed") {
                return v;
            }
        }
        tokio::time::sleep(Duration::from_millis(40)).await;
    }
    json!({ "status": "timeout" })
}

async fn harness() -> Option<(Router, Ctx, tokio::sync::MutexGuard<'static, ()>)> {
    let pool = pool_or_skip().await?;
    let guard = env_lock().lock().await;
    let upload_dir = std::env::temp_dir().join(format!("lcm-dx-api-{}", Uuid::new_v4().simple()));
    std::fs::create_dir_all(&upload_dir).ok()?;
    install_env(&upload_dir);
    let state = AppState::for_tests(pool.clone());
    let ctx = seed(&pool, &upload_dir, &state).await;
    Some((app(state), ctx, guard))
}

#[tokio::test]
async fn i1_sync_pdf_no_enquiry() {
    let Some((app, ctx, _g)) = harness().await else {
        return;
    };
    let before = enquiry_count(&ctx.pool, &ctx.tenant_a).await;
    let (ct, body) = multipart(&[("invoice.pdf", TINY_PDF)]);
    let (st, bytes, _) = send(
        app,
        auth_post("/api/doc-extract/jobs", &ctx.token_a, &ct, body),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_no_key_leak(&bytes);
    let v = json_of(&bytes);
    assert_eq!(v["status"], "needs_review");
    assert!(v["files"][0]["fields"]["customerCompanyName"].is_string());
    assert_eq!(enquiry_count(&ctx.pool, &ctx.tenant_a).await, before);
    let _ = ctx.staff_a;
}

#[tokio::test]
async fn i2_four_pdfs_accepted_then_review() {
    let Some((app, ctx, _g)) = harness().await else {
        return;
    };
    let files: Vec<(&str, &[u8])> = vec![
        ("a.pdf", TINY_PDF),
        ("b.pdf", TINY_PDF),
        ("c.pdf", TINY_PDF),
        ("d.pdf", TINY_PDF),
    ];
    let (ct, body) = multipart(&files);
    let (st, bytes, _) = send(
        app.clone(),
        auth_post("/api/doc-extract/jobs", &ctx.token_a, &ct, body),
    )
    .await;
    assert_eq!(st, StatusCode::ACCEPTED);
    let v = json_of(&bytes);
    let id = v["jobId"].as_str().unwrap().to_string();
    let done = wait_status(&app, &ctx.token_a, &id, "needs_review").await;
    assert_eq!(done["status"], "needs_review");
}

#[tokio::test]
async fn i3_zip_async_and_zip_slip_rejected() {
    let Some((app, ctx, _g)) = harness().await else {
        return;
    };
    let before = job_count(&ctx.pool, &ctx.tenant_a).await;
    let zip = zip_two_pdfs();
    let (ct, body) = multipart(&[("batch.zip", zip.as_slice())]);
    let (st, bytes, _) = send(
        app.clone(),
        auth_post("/api/doc-extract/jobs", &ctx.token_a, &ct, body),
    )
    .await;
    assert_eq!(st, StatusCode::ACCEPTED);
    let v = json_of(&bytes);
    let id = v["jobId"].as_str().unwrap();
    let dir = uploads_root().join(&ctx.tenant_a).join(id);
    assert!(dir.exists(), "unzipped files should land under tenant/job");

    let slip = zip_named("../etc/passwd", b"nope");
    let (ct, body) = multipart(&[("bad.zip", slip.as_slice())]);
    let (st, bytes, _) = send(
        app,
        auth_post("/api/doc-extract/jobs", &ctx.token_a, &ct, body),
    )
    .await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    assert_eq!(job_count(&ctx.pool, &ctx.tenant_a).await, before + 1);
    let _ = bytes;
}

#[tokio::test]
async fn i4_exe_and_empty_multipart() {
    let Some((app, ctx, _g)) = harness().await else {
        return;
    };
    let (ct, body) = multipart(&[("payload.exe", b"MZ")]);
    let (st, _, _) = send(
        app.clone(),
        auth_post("/api/doc-extract/jobs", &ctx.token_a, &ct, body),
    )
    .await;
    assert_eq!(st, StatusCode::BAD_REQUEST);

    let req = Request::builder()
        .method("POST")
        .uri("/api/doc-extract/jobs")
        .header("authorization", format!("Bearer {}", ctx.token_a))
        .header("content-type", "multipart/form-data; boundary=empty")
        .body(Body::from("--empty--\r\n"))
        .unwrap();
    let (st, _, _) = send(app, req).await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn i5_authz() {
    let Some((app, ctx, _g)) = harness().await else {
        return;
    };
    let (ct, body) = multipart(&[("invoice.pdf", TINY_PDF)]);
    let (st, _, _) = send(
        app.clone(),
        Request::builder()
            .method("POST")
            .uri("/api/doc-extract/jobs")
            .header("content-type", &ct)
            .body(Body::from(body.clone()))
            .unwrap(),
    )
    .await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    let (st, _, _) = send(
        app.clone(),
        auth_post(
            "/api/doc-extract/jobs",
            &ctx.token_portal,
            &ct,
            body.clone(),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN);

    let (st, _, _) = send(
        app,
        auth_post("/api/doc-extract/jobs", &ctx.token_pricing, &ct, body),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn i6_tenant_isolation() {
    let Some((app, ctx, _g)) = harness().await else {
        return;
    };
    let (ct, body) = multipart(&[("invoice.pdf", TINY_PDF)]);
    let (st, bytes, _) = send(
        app.clone(),
        auth_post("/api/doc-extract/jobs", &ctx.token_a, &ct, body),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let id = json_of(&bytes)["jobId"].as_str().unwrap().to_string();
    let file_id = json_of(&bytes)["files"][0]["id"]
        .as_str()
        .unwrap()
        .to_string();
    let (st, _, _) = send(
        app.clone(),
        auth_get(&format!("/api/doc-extract/jobs/{id}"), &ctx.token_b),
    )
    .await;
    assert_eq!(st, StatusCode::NOT_FOUND);
    let (st, _, _) = send(
        app,
        auth_get(
            &format!("/api/doc-extract/jobs/{id}/files/{file_id}/content"),
            &ctx.token_b,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn i7_file_content_matches() {
    let Some((app, ctx, _g)) = harness().await else {
        return;
    };
    let png = tiny_png();
    let (ct, body) = multipart(&[("scan.png", png.as_slice())]);
    let (st, bytes, _) = send(
        app.clone(),
        auth_post("/api/doc-extract/jobs", &ctx.token_a, &ct, body),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let v = json_of(&bytes);
    let job_id = v["jobId"].as_str().unwrap();
    let file_id = v["files"][0]["id"].as_str().unwrap();
    let (st, raw, mime) = send(
        app,
        auth_get(
            &format!("/api/doc-extract/jobs/{job_id}/files/{file_id}/content"),
            &ctx.token_a,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(raw, png);
    assert!(mime.unwrap_or_default().contains("image/png"));
}

#[tokio::test]
async fn i8_i9_i10_commit_flow() {
    let Some((app, ctx, _g)) = harness().await else {
        return;
    };
    let before = enquiry_count(&ctx.pool, &ctx.tenant_a).await;
    let (ct, body) = multipart(&[("invoice.pdf", TINY_PDF)]);
    let (st, bytes, _) = send(
        app.clone(),
        auth_post("/api/doc-extract/jobs", &ctx.token_a, &ct, body),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let v = json_of(&bytes);
    let job_id = v["jobId"].as_str().unwrap().to_string();
    let file_id = v["files"][0]["id"].as_str().unwrap().to_string();
    let commit_uri = format!("/api/doc-extract/jobs/{job_id}/files/{file_id}/commit");

    let (st, _, _) = send(
        app.clone(),
        auth_json(
            &commit_uri,
            &ctx.token_a,
            json!({"enquiry": {"commodityDescription": "x"}}),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    assert_eq!(enquiry_count(&ctx.pool, &ctx.tenant_a).await, before);

    let (st, bytes, _) = send(
        app.clone(),
        auth_json(
            &commit_uri,
            &ctx.token_a,
            json!({
                "enquiry": {
                    "clientId": ctx.client_a,
                    "commodityDescription": "Auto parts",
                    "internalNotes": "BL: ABC1234567",
                    "cargoLines": [{"description": "Auto parts", "quantity": 2}]
                }
            }),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED);
    let created = json_of(&bytes);
    assert!(created["enquiryId"].as_str().unwrap().starts_with('e'));
    assert_eq!(enquiry_count(&ctx.pool, &ctx.tenant_a).await, before + 1);

    let (st, _, _) = send(
        app,
        auth_json(
            &commit_uri,
            &ctx.token_a,
            json!({"enquiry": {"clientId": ctx.client_a}}),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::CONFLICT);
}

#[tokio::test]
async fn i11_discard_then_commit() {
    let Some((app, ctx, _g)) = harness().await else {
        return;
    };
    let (ct, body) = multipart(&[("invoice.pdf", TINY_PDF)]);
    let (st, bytes, _) = send(
        app.clone(),
        auth_post("/api/doc-extract/jobs", &ctx.token_a, &ct, body),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let v = json_of(&bytes);
    let job_id = v["jobId"].as_str().unwrap().to_string();
    let file_id = v["files"][0]["id"].as_str().unwrap().to_string();
    let (st, _, _) = send(
        app.clone(),
        auth_json(
            &format!("/api/doc-extract/jobs/{job_id}/files/{file_id}/discard"),
            &ctx.token_a,
            json!({}),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let (st, _, _) = send(
        app,
        auth_json(
            &format!("/api/doc-extract/jobs/{job_id}/files/{file_id}/commit"),
            &ctx.token_a,
            json!({"enquiry": {"clientId": ctx.client_a}}),
        ),
    )
    .await;
    assert!(st == StatusCode::NOT_FOUND || st == StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn i12_fake_llm_error_no_enquiry() {
    let Some((app, ctx, _g)) = harness().await else {
        return;
    };
    std::env::set_var("DOC_EXTRACT_FAKE_LLM_ERROR", "true");
    let before = enquiry_count(&ctx.pool, &ctx.tenant_a).await;
    let (ct, body) = multipart(&[("invoice.pdf", TINY_PDF)]);
    let (st, bytes, _) = send(
        app,
        auth_post("/api/doc-extract/jobs", &ctx.token_a, &ct, body),
    )
    .await;
    std::env::remove_var("DOC_EXTRACT_FAKE_LLM_ERROR");
    assert_eq!(st, StatusCode::OK);
    let v = json_of(&bytes);
    assert_eq!(v["status"], "failed");
    assert_eq!(v["files"][0]["status"], "failed");
    assert_eq!(enquiry_count(&ctx.pool, &ctx.tenant_a).await, before);
}

#[tokio::test]
async fn i13_integrations_alias() {
    let Some((app, ctx, _g)) = harness().await else {
        return;
    };
    let (ct, body) = multipart(&[("invoice.pdf", TINY_PDF)]);
    let (st, bytes, _) = send(
        app,
        auth_post("/api/integrations/doc-extract", &ctx.token_a, &ct, body),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(json_of(&bytes)["status"], "needs_review");
}

#[tokio::test]
async fn i14_path_escape_ignored() {
    let Some((app, ctx, _g)) = harness().await else {
        return;
    };
    let job_id = format!("dxj_{}", &Uuid::new_v4().simple().to_string()[..12]);
    let file_id = format!("dxf_{}", &Uuid::new_v4().simple().to_string()[..12]);
    let dir = ctx.upload_dir.join(&ctx.tenant_a).join(&job_id);
    std::fs::create_dir_all(&dir).unwrap();
    sqlx::query(
        r#"INSERT INTO doc_extract_jobs (id, tenant_id, filename, status, storage_dir, file_count, progress_percent, created_by, created_at)
           VALUES ($1,$2,'x','needs_review',$3,1,100,$4,NOW())"#,
    )
    .bind(&job_id)
    .bind(&ctx.tenant_a)
    .bind(dir.to_string_lossy().as_ref())
    .bind(&ctx.staff_a)
    .execute(&ctx.pool)
    .await
    .unwrap();
    sqlx::query(
        r#"INSERT INTO doc_extract_files (id, job_id, tenant_id, filename, content_type, source_path, status, byte_size)
           VALUES ($1,$2,$3,'evil.pdf','application/pdf','/etc/passwd','needs_review',8)"#,
    )
    .bind(&file_id)
    .bind(&job_id)
    .bind(&ctx.tenant_a)
    .execute(&ctx.pool)
    .await
    .unwrap();
    let (st, _, _) = send(
        app.clone(),
        auth_get(
            &format!("/api/doc-extract/jobs/{job_id}/files/{file_id}/content"),
            &ctx.token_a,
        ),
    )
    .await;
    assert_eq!(st, StatusCode::NOT_FOUND);

    let (st, _, _) = send(
        app,
        auth_get(
            &format!("/api/doc-extract/jobs/{job_id}/files/../../etc/passwd/content"),
            &ctx.token_a,
        ),
    )
    .await;
    assert!(st == StatusCode::NOT_FOUND || st == StatusCode::BAD_REQUEST);
    let _ = ctx.staff_b;
    let _ = ctx.portal_a;
    let _ = ctx.pricing_a;
    let _ = ctx.tenant_b;
}

#[tokio::test]
async fn security_zip_bomb_cookie_csrf_oversize() {
    let Some((base_app, ctx, _g)) = harness().await else {
        return;
    };
    let bomb = zip_named("big.pdf", &[b'x'; 4096]);
    let (ct, body) = multipart(&[("bomb.zip", bomb.as_slice())]);
    let (st, bytes, _) = send(
        base_app.clone(),
        auth_post("/api/doc-extract/jobs", &ctx.token_a, &ct, body),
    )
    .await;
    assert_eq!(st, StatusCode::BAD_REQUEST);
    assert_no_key_leak(&bytes);

    let cookie_req = Request::builder()
        .method("POST")
        .uri("/api/doc-extract/jobs")
        .header(
            "cookie",
            format!("lcm_access={}; lcm_csrf=aaa", ctx.token_a),
        )
        .header("content-type", "application/json")
        .body(Body::from("{}"))
        .unwrap();
    let (st, bytes, _) = send(base_app.clone(), cookie_req).await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    assert!(String::from_utf8_lossy(&bytes).contains("CSRF"));

    let limited = crate::routes::doc_extract::router()
        .layer(RequestBodyLimitLayer::new(80))
        .with_state(AppState::for_tests(ctx.pool.clone()));
    let (ct, body) = multipart(&[("invoice.pdf", TINY_PDF)]);
    let oversize = Request::builder()
        .method("POST")
        .uri("/api/doc-extract/jobs")
        .header("authorization", format!("Bearer {}", ctx.token_a))
        .header("content-type", &ct)
        .header("content-length", body.len())
        .body(Body::from(body))
        .unwrap();
    let (st, _, _) = send(limited, oversize).await;
    assert_eq!(st, StatusCode::PAYLOAD_TOO_LARGE);
}
