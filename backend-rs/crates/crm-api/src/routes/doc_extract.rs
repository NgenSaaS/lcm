//! Staff AI document ingest: dual-path extract + verify-then-commit enquiry.

use crate::routes::enquiries::{fetch_enquiry_json, persist_line_items};
use crate::routes::enquiry_persist::{jstr, persist_cargo_lines, persist_enquiry_columns};
use crate::routes::staff::require_staff;
use crate::state::AppState;
use axum::extract::{Multipart, Path, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use lcm_doc_extract::{
    file_json, job_json, load_job_files, process_job, safe_unzip, should_run_async, uploads_root,
    ExtractConfig, ALLOWED_EXTS,
};
use lcm_kafka::{EventPublisher, TOPIC_DOC_EXTRACT};
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/doc-extract/jobs", get(list_jobs).post(upload_jobs))
        .route("/api/doc-extract/jobs/{id}", get(get_job))
        .route(
            "/api/doc-extract/jobs/{id}/files/{file_id}/content",
            get(file_content),
        )
        .route(
            "/api/doc-extract/jobs/{id}/files/{file_id}/commit",
            post(commit_file),
        )
        .route(
            "/api/doc-extract/jobs/{id}/files/{file_id}/discard",
            post(discard_file),
        )
        .route("/api/integrations/doc-extract", post(upload_jobs))
}

struct InFile {
    filename: String,
    content_type: String,
    bytes: Vec<u8>,
}

fn ext_ok(name: &str) -> bool {
    let lower = name.to_lowercase();
    ALLOWED_EXTS
        .iter()
        .any(|e| lower.ends_with(&format!(".{e}")))
}

fn looks_zip(name: &str, ct: &str) -> bool {
    let n = name.to_lowercase();
    n.ends_with(".zip") || ct.contains("zip")
}

fn sanitize_filename(name: &str) -> String {
    let base = std::path::Path::new(name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("document");
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() {
        "document".into()
    } else {
        cleaned.chars().take(180).collect()
    }
}

/// Content reads must stay under `{uploads}/{tenant}/{job}` even if a leftover path is in the DB.
fn source_path_allowed(path: &str, tenant_id: &str, job_id: &str) -> bool {
    if path.contains("..") {
        return false;
    }
    let root = uploads_root().join(tenant_id).join(job_id);
    let root_s = root.to_string_lossy().replace('\\', "/");
    let path_s = path.replace('\\', "/");
    path_s == root_s || path_s.starts_with(&format!("{root_s}/"))
}

async fn parse_multipart(
    mut multipart: Multipart,
) -> Result<Vec<InFile>, (StatusCode, Json<Value>)> {
    let mut files = Vec::new();
    while let Ok(Some(field)) = multipart.next_field().await {
        let name = field.name().unwrap_or("").to_string();
        if name != "file" && name != "files" && !name.is_empty() {
            continue;
        }
        let filename = field
            .file_name()
            .map(|s| s.to_string())
            .unwrap_or_else(|| "document".into());
        let content_type = field
            .content_type()
            .unwrap_or("application/octet-stream")
            .to_string();
        let bytes = field.bytes().await.map_err(|e| {
            (
                StatusCode::BAD_REQUEST,
                Json(json!({"detail": e.to_string()})),
            )
        })?;
        if bytes.is_empty() {
            continue;
        }
        files.push(InFile {
            filename,
            content_type,
            bytes: bytes.to_vec(),
        });
    }
    if files.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "multipart field 'file' (or 'files') required"})),
        ));
    }
    Ok(files)
}

fn expand_uploads(
    incoming: Vec<InFile>,
    cfg: &ExtractConfig,
) -> Result<(Vec<InFile>, bool), (StatusCode, Json<Value>)> {
    let mut out = Vec::new();
    let mut had_zip = false;
    for f in incoming {
        if looks_zip(&f.filename, &f.content_type) {
            had_zip = true;
            let entries = safe_unzip(&f.bytes, cfg).map_err(|e| {
                (
                    StatusCode::BAD_REQUEST,
                    Json(json!({"detail": e.to_string()})),
                )
            })?;
            if entries.is_empty() {
                return Err((
                    StatusCode::BAD_REQUEST,
                    Json(json!({"detail": "ZIP contained no files"})),
                ));
            }
            for e in entries {
                if !ext_ok(&e.filename) || looks_zip(&e.filename, "") {
                    continue;
                }
                let ct = guess_ct(&e.filename);
                out.push(InFile {
                    filename: e.filename,
                    content_type: ct,
                    bytes: e.bytes,
                });
            }
        } else {
            if !ext_ok(&f.filename) {
                return Err((
                    StatusCode::BAD_REQUEST,
                    Json(json!({"detail": format!("unsupported file type: {}", f.filename)})),
                ));
            }
            out.push(f);
        }
    }
    if out.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "no supported documents after unpack"})),
        ));
    }
    Ok((out, had_zip))
}

fn guess_ct(name: &str) -> String {
    let l = name.to_lowercase();
    if l.ends_with(".pdf") {
        "application/pdf".into()
    } else if l.ends_with(".png") {
        "image/png".into()
    } else if l.ends_with(".webp") {
        "image/webp".into()
    } else if l.ends_with(".jpg") || l.ends_with(".jpeg") {
        "image/jpeg".into()
    } else {
        "application/octet-stream".into()
    }
}

async fn persist_batch(
    state: &AppState,
    tenant_id: &str,
    user_id: &str,
    files: &[InFile],
    initial_status: &str,
) -> Result<(String, String), (StatusCode, Json<Value>)> {
    let job_id = format!("dxj_{}", Uuid::new_v4().simple());
    let dir = uploads_root().join(tenant_id).join(&job_id);
    tokio::fs::create_dir_all(&dir).await.map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": e.to_string()})),
        )
    })?;
    let dir_str = dir.to_string_lossy().to_string();
    let first_name = files
        .first()
        .map(|f| f.filename.clone())
        .unwrap_or_else(|| "batch".into());
    sqlx::query(
        r#"INSERT INTO doc_extract_jobs
           (id, tenant_id, filename, status, storage_dir, file_count, progress_percent, created_by, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,0,$7,NOW())"#,
    )
    .bind(&job_id)
    .bind(tenant_id)
    .bind(&first_name)
    .bind(initial_status)
    .bind(&dir_str)
    .bind(files.len() as i32)
    .bind(user_id)
    .execute(&state.db)
    .await
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": e.to_string()})),
        )
    })?;

    for (i, f) in files.iter().enumerate() {
        let file_id = format!("dxf_{}", Uuid::new_v4().simple());
        let safe = sanitize_filename(&f.filename);
        let path = dir.join(format!("{:03}_{}", i + 1, safe));
        tokio::fs::write(&path, &f.bytes).await.map_err(|e| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail": e.to_string()})),
            )
        })?;
        let path_str = path.to_string_lossy().to_string();
        sqlx::query(
            r#"INSERT INTO doc_extract_files
               (id, job_id, tenant_id, filename, content_type, source_path, status, byte_size)
               VALUES ($1,$2,$3,$4,$5,$6,'pending',$7)"#,
        )
        .bind(&file_id)
        .bind(&job_id)
        .bind(tenant_id)
        .bind(&f.filename)
        .bind(&f.content_type)
        .bind(&path_str)
        .bind(f.bytes.len() as i64)
        .execute(&state.db)
        .await
        .map_err(|e| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail": e.to_string()})),
            )
        })?;
    }
    Ok((job_id, dir_str))
}

async fn job_response(
    state: &AppState,
    tenant_id: &str,
    job_id: &str,
    status: StatusCode,
) -> axum::response::Response {
    match load_job_files(&state.db, tenant_id, job_id).await {
        Ok((job, files)) => {
            let files_json: Vec<_> = files.iter().map(file_json).collect();
            (status, Json(job_json(&job, &files_json))).into_response()
        }
        Err(_) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": "job created but could not be loaded"})),
        )
            .into_response(),
    }
}

#[utoipa::path(post, path = "/api/doc-extract/jobs", tag = "doc-extract", responses((status = 200), (status = 202)))]
pub async fn upload_jobs(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    multipart: Multipart,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if user.role == "pricing" {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({"detail": "Sales staff only"})),
        )
            .into_response();
    }
    let incoming = match parse_multipart(multipart).await {
        Ok(v) => v,
        Err(e) => return e.into_response(),
    };
    let cfg = ExtractConfig::from_env();
    let (files, had_zip) = match expand_uploads(incoming, &cfg) {
        Ok(v) => v,
        Err(e) => return e.into_response(),
    };
    let async_path = should_run_async(files.len(), had_zip);
    let initial = if async_path { "queued" } else { "processing" };
    let (job_id, _dir) =
        match persist_batch(&state, &user.tenant_id, &user.id, &files, initial).await {
            Ok(v) => v,
            Err(e) => return e.into_response(),
        };

    if async_path {
        let payload = json!({ "jobId": job_id, "tenantId": user.tenant_id });
        let _ = state
            .kafka
            .publish(TOPIC_DOC_EXTRACT, Some(&job_id), payload)
            .await;
        let db = state.db.clone();
        let jid = job_id.clone();
        tokio::spawn(async move {
            if let Err(e) = process_job(&db, &jid).await {
                tracing::error!(job_id = %jid, error = %e, "doc-extract async failed");
                let _ = sqlx::query(
                    "UPDATE doc_extract_jobs SET status = 'failed', error = $2, completed_at = NOW() WHERE id = $1 AND status IN ('queued','processing')",
                )
                .bind(&jid)
                .bind(e.to_string())
                .execute(&db)
                .await;
            }
        });
        return job_response(&state, &user.tenant_id, &job_id, StatusCode::ACCEPTED).await;
    }

    if let Err(e) = process_job(&state.db, &job_id).await {
        tracing::error!(job_id = %job_id, error = %e, "doc-extract sync failed");
        let _ = sqlx::query(
            "UPDATE doc_extract_jobs SET status = 'failed', error = $2, completed_at = NOW() WHERE id = $1",
        )
        .bind(&job_id)
        .bind(e.to_string())
        .execute(&state.db)
        .await;
    }
    job_response(&state, &user.tenant_id, &job_id, StatusCode::OK).await
}

#[utoipa::path(get, path = "/api/doc-extract/jobs", tag = "doc-extract", responses((status = 200)))]
pub async fn list_jobs(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let mut rls = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let rows: Vec<(String, String, Option<String>, i32, i32, Option<String>)> = sqlx::query_as(
        r#"SELECT id, status, filename, COALESCE(file_count,0), COALESCE(progress_percent,0), error
           FROM doc_extract_jobs WHERE tenant_id = $1
           ORDER BY created_at DESC NULLS LAST LIMIT 50"#,
    )
    .bind(&user.tenant_id)
    .fetch_all(&mut *rls)
    .await
    .unwrap_or_default();
    let items: Vec<_> = rows
        .into_iter()
        .map(|(id, status, filename, file_count, progress, error)| {
            json!({
                "id": id,
                "jobId": id,
                "status": status,
                "filename": filename,
                "fileCount": file_count,
                "progressPercent": progress,
                "error": error,
            })
        })
        .collect();
    Json(json!({ "items": items })).into_response()
}

#[utoipa::path(get, path = "/api/doc-extract/jobs/{id}", tag = "doc-extract", responses((status = 200)))]
pub async fn get_job(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    match load_job_files(&state.db, &user.tenant_id, &id).await {
        Ok((job, files)) => {
            let files_json: Vec<_> = files.iter().map(file_json).collect();
            Json(job_json(&job, &files_json)).into_response()
        }
        Err(_) => (
            StatusCode::NOT_FOUND,
            Json(json!({"detail": "Job not found"})),
        )
            .into_response(),
    }
}

pub async fn file_content(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path((id, file_id)): Path<(String, String)>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let mut rls = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let row: Option<(String, Option<String>, String)> = sqlx::query_as(
        r#"SELECT filename, content_type, source_path
           FROM doc_extract_files
           WHERE id = $1 AND job_id = $2 AND tenant_id = $3"#,
    )
    .bind(&file_id)
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&mut *rls)
    .await
    .ok()
    .flatten();
    let Some((filename, ct, path)) = row else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail": "File not found"})),
        )
            .into_response();
    };
    if !source_path_allowed(&path, &user.tenant_id, &id) {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail": "File not found"})),
        )
            .into_response();
    }
    match tokio::fs::read(&path).await {
        Ok(bytes) => {
            let mime = ct.unwrap_or_else(|| guess_ct(&filename));
            (
                StatusCode::OK,
                [
                    (header::CONTENT_TYPE, mime),
                    (
                        header::CONTENT_DISPOSITION,
                        format!("inline; filename=\"{}\"", sanitize_filename(&filename)),
                    ),
                ],
                bytes,
            )
                .into_response()
        }
        Err(_) => (
            StatusCode::NOT_FOUND,
            Json(json!({"detail": "File missing on disk"})),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CommitBody {
    enquiry: Option<Value>,
    client_id: Option<String>,
}

pub async fn commit_file(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path((id, file_id)): Path<(String, String)>,
    Json(body): Json<CommitBody>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let row: Option<(String, Option<Value>)> = sqlx::query_as(
        r#"SELECT status, result_json FROM doc_extract_files
           WHERE id = $1 AND job_id = $2 AND tenant_id = $3"#,
    )
    .bind(&file_id)
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    let Some((status, extracted)) = row else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail": "File not found"})),
        )
            .into_response();
    };
    if status == "committed" {
        return (
            StatusCode::CONFLICT,
            Json(json!({"detail": "File already committed"})),
        )
            .into_response();
    }
    if status != "needs_review" && status != "failed" {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": format!("Cannot commit file in status {status}")})),
        )
            .into_response();
    }

    let mut enquiry = body
        .enquiry
        .unwrap_or_else(|| extracted.unwrap_or(json!({})));
    if let Some(cid) = body.client_id.filter(|s| !s.is_empty()) {
        if let Some(obj) = enquiry.as_object_mut() {
            obj.insert("clientId".into(), json!(cid));
        }
    }
    let client_id = jstr(&enquiry, "clientId").filter(|s| !s.is_empty());
    let Some(client_id) = client_id else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "clientId is required to commit an enquiry"})),
        )
            .into_response();
    };

    let enquiry_id = jstr(&enquiry, "id")
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("e_{}", Uuid::new_v4().simple()));

    let mut tx = match state.db.begin().await {
        Ok(t) => t,
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail": e.to_string()})),
            )
                .into_response();
        }
    };
    if let Err(e) = lcm_db::apply_rls_session(&mut tx, &user.tenant_id).await {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }

    // Enquiries committed from a document are numbered by the server like any other.
    let enquiry_no = match jstr(&enquiry, "enquiryId").filter(|v| !v.trim().is_empty()) {
        Some(v) => v,
        None => match lcm_enquiry::numbering::next_code(
            &mut tx,
            &user.tenant_id,
            lcm_enquiry::numbering::DocKind::Enquiry,
        )
        .await
        {
            Ok(code) => code,
            Err(e) => {
                let _ = tx.rollback().await;
                tracing::error!(error = %e, "enquiry number");
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(json!({"detail": "Could not assign an enquiry number."})),
                )
                    .into_response();
            }
        },
    };
    let ins = sqlx::query(
        r#"INSERT INTO enquiries (id, tenant_id, client_id, enquiry_id, status_code, created_at, updated_at)
           VALUES ($1, $2, $3, $4, COALESCE($5, 'New'), NOW(), NOW())"#,
    )
    .bind(&enquiry_id)
    .bind(&user.tenant_id)
    .bind(&client_id)
    .bind(&enquiry_no)
    .bind(jstr(&enquiry, "status"))
    .execute(&mut *tx)
    .await;
    if let Err(e) = ins {
        let _ = tx.rollback().await;
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }
    if let Err(e) = persist_enquiry_columns(&mut tx, &user.tenant_id, &enquiry_id, &enquiry).await {
        let _ = tx.rollback().await;
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }
    if let Err(e) = persist_cargo_lines(&mut tx, &user.tenant_id, &enquiry_id, &enquiry).await {
        let _ = tx.rollback().await;
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }
    if let Err(e) = persist_line_items(&mut tx, &user.tenant_id, &enquiry_id, &enquiry).await {
        let _ = tx.rollback().await;
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }
    if let Err(e) = sqlx::query(
        r#"UPDATE doc_extract_files
           SET status = 'committed', enquiry_id = $3, completed_at = NOW()
           WHERE id = $1 AND tenant_id = $2"#,
    )
    .bind(&file_id)
    .bind(&user.tenant_id)
    .bind(&enquiry_id)
    .execute(&mut *tx)
    .await
    {
        let _ = tx.rollback().await;
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }
    let _ = sqlx::query(
        r#"UPDATE doc_extract_jobs
           SET enquiry_id = $3, reviewed_by_user_id = $4,
               status = CASE
                 WHEN (SELECT COUNT(*) FROM doc_extract_files f
                       WHERE f.job_id = $1 AND f.status NOT IN ('committed','discarded','failed')) = 0
                 THEN 'committed' ELSE status END
           WHERE id = $1 AND tenant_id = $2"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&enquiry_id)
    .bind(&user.id)
    .execute(&mut *tx)
    .await;

    if let Err(e) = tx.commit().await {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }

    match fetch_enquiry_json(&state, &user.tenant_id, &enquiry_id).await {
        Some(item) => (
            StatusCode::CREATED,
            Json(json!({"enquiryId": enquiry_id, "enquiry": item, "fileId": file_id})),
        )
            .into_response(),
        None => (
            StatusCode::CREATED,
            Json(json!({"enquiryId": enquiry_id, "fileId": file_id})),
        )
            .into_response(),
    }
}

pub async fn discard_file(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path((id, file_id)): Path<(String, String)>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let mut rls = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let n = sqlx::query(
        r#"UPDATE doc_extract_files SET status = 'discarded', completed_at = NOW()
           WHERE id = $1 AND job_id = $2 AND tenant_id = $3 AND status <> 'committed'"#,
    )
    .bind(&file_id)
    .bind(&id)
    .bind(&user.tenant_id)
    .execute(&mut *rls)
    .await
    .map(|r| r.rows_affected())
    .unwrap_or(0);
    if let Err(e) = rls.commit().await {
        return crate::routes::staff::rls_error(&e).into_response();
    }
    if n == 0 {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"detail": "File not found or already committed"})),
        )
            .into_response();
    }
    Json(json!({"ok": true, "fileId": file_id, "status": "discarded"})).into_response()
}
