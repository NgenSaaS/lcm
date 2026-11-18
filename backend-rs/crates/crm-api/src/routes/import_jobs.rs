//! Bulk import upload, list, cancel, templates (Excel via calamine / rust_xlsxwriter).

use crate::routes::staff::require_staff;
use crate::state::AppState;
use axum::extract::{Multipart, Path, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use lcm_kafka::{EventPublisher, TOPIC_BULK_IMPORT};
use serde::Deserialize;
use serde_json::json;
use std::path::PathBuf;
use uuid::Uuid;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/import-jobs", get(list_import_jobs))
        .route("/api/import-jobs/upload", post(upload_import_job))
        .route("/api/import-jobs/enqueue", post(enqueue_import_job))
        .route(
            "/api/import-jobs/templates/{entity}",
            get(download_template),
        )
        .route("/api/import-jobs/{id}", get(get_import_job))
        .route("/api/import-jobs/{id}/cancel", post(cancel_import_job))
}

#[derive(Deserialize)]
pub struct ListQuery {
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Deserialize)]
pub struct UploadQuery {
    #[serde(alias = "entityType")]
    pub entity_type: String,
}

fn job_json(
    id: &str,
    entity_type: &str,
    status: &str,
    file_name: &str,
    total: i32,
    processed: i32,
    success: i32,
    rejected: i32,
    cancel: bool,
    error: Option<&str>,
    created_by: Option<&str>,
) -> serde_json::Value {
    let progress = if total > 0 {
        ((processed as f64 / total as f64) * 100.0).round() as i32
    } else {
        0
    };
    json!({
        "id": id,
        "entityType": entity_type,
        "status": status,
        "fileName": file_name,
        "totalRows": total,
        "processedRows": processed,
        "successCount": success,
        "rejectedCount": rejected,
        "progressPercent": progress,
        "hasRejections": rejected > 0,
        "cancelRequested": cancel,
        "errorMessage": error,
        "createdByUserId": created_by,
    })
}

fn uploads_root() -> PathBuf {
    PathBuf::from(
        std::env::var("BULK_IMPORT_UPLOAD_DIR").unwrap_or_else(|_| "/app/uploads/imports".into()),
    )
}

fn client_template_headers() -> &'static [&'static str] {
    &[
        "clientName",
        "email",
        "phone",
        "companyName",
        "status",
        "address",
        "city",
        "state",
        "country",
        "gstTaxId",
        "industry",
        "contactPersonName",
        "notes",
    ]
}

#[utoipa::path(get, path = "/api/import-jobs", tag = "import-jobs", responses((status = 200)))]
pub async fn list_import_jobs(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Query(q): Query<ListQuery>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let limit = q.limit.unwrap_or(50).clamp(1, 200);
    let offset = q.offset.unwrap_or(0).max(0);
    let mut rls = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let rows = sqlx::query_as::<
        _,
        (
            String,
            String,
            String,
            String,
            i32,
            i32,
            i32,
            i32,
            bool,
            Option<String>,
            Option<String>,
        ),
    >(
        r#"SELECT id, entity_type, status, file_name,
                  total_rows, processed_rows, success_count, rejected_count,
                  COALESCE(cancel_requested,false), error_message, created_by_user_id
           FROM bulk_import_jobs WHERE tenant_id = $1
           ORDER BY created_at DESC NULLS LAST LIMIT $2 OFFSET $3"#,
    )
    .bind(&user.tenant_id)
    .bind(limit)
    .bind(offset)
    .fetch_all(&mut *rls)
    .await
    .unwrap_or_default();
    let items: Vec<_> = rows
        .into_iter()
        .map(|(id, et, st, fnm, tot, proc, suc, rej, cancel, err, by)| {
            job_json(
                &id,
                &et,
                &st,
                &fnm,
                tot,
                proc,
                suc,
                rej,
                cancel,
                err.as_deref(),
                by.as_deref(),
            )
        })
        .collect();
    Json(json!({
        "items": items,
        "total": items.len(),
        "limit": limit,
        "offset": offset,
        "hasMore": items.len() as i64 == limit,
        "nextCursor": null
    }))
    .into_response()
}

pub async fn get_import_job(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let mut rls = match crate::routes::staff::tenant_tx(&state, &user.tenant_id).await {
        Ok(t) => t,
        Err(e) => return e.into_response(),
    };
    let row = sqlx::query_as::<
        _,
        (
            String,
            String,
            String,
            String,
            i32,
            i32,
            i32,
            i32,
            bool,
            Option<String>,
            Option<String>,
        ),
    >(
        r#"SELECT id, entity_type, status, file_name,
                  total_rows, processed_rows, success_count, rejected_count,
                  COALESCE(cancel_requested,false), error_message, created_by_user_id
           FROM bulk_import_jobs WHERE id = $1 AND tenant_id = $2"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&mut *rls)
    .await
    .ok()
    .flatten();
    match row {
        Some((id, et, st, fnm, tot, proc, suc, rej, cancel, err, by)) => Json(job_json(
            &id,
            &et,
            &st,
            &fnm,
            tot,
            proc,
            suc,
            rej,
            cancel,
            err.as_deref(),
            by.as_deref(),
        ))
        .into_response(),
        None => (
            StatusCode::NOT_FOUND,
            Json(json!({"detail":"Job not found"})),
        )
            .into_response(),
    }
}

pub async fn download_template(Path(entity): Path<String>) -> Response {
    let headers_list = match entity.as_str() {
        "clients" | "client" => client_template_headers(),
        other => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({"detail": format!("Unsupported entityType: {other}")})),
            )
                .into_response();
        }
    };
    match build_xlsx_template(headers_list) {
        Ok(bytes) => (
            StatusCode::OK,
            [
                (
                    header::CONTENT_TYPE,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                ),
                (
                    header::CONTENT_DISPOSITION,
                    &format!("attachment; filename=\"{entity}-import-template.xlsx\""),
                ),
            ],
            bytes,
        )
            .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response(),
    }
}

fn build_xlsx_template(headers_list: &[&str]) -> anyhow::Result<Vec<u8>> {
    use rust_xlsxwriter::Workbook;
    let mut workbook = Workbook::new();
    let sheet = workbook.add_worksheet();
    sheet.set_name("Data")?;
    for (i, h) in headers_list.iter().enumerate() {
        sheet.write_string(0, i as u16, *h)?;
    }
    Ok(workbook.save_to_buffer()?)
}

pub async fn upload_import_job(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Query(q): Query<UploadQuery>,
    mut multipart: Multipart,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    if !user.is_super_user && user.role != "admin" {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({"detail": "Admin required for bulk import"})),
        )
            .into_response();
    }
    let entity = q.entity_type.to_lowercase();
    if entity != "clients" {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "Rust worker currently supports entityType=clients"})),
        )
            .into_response();
    }

    let mut file_name = String::from("upload.xlsx");
    let mut file_bytes: Option<Vec<u8>> = None;
    while let Ok(Some(field)) = multipart.next_field().await {
        let name = field.name().unwrap_or("").to_string();
        if name == "file" || name.is_empty() {
            file_name = field
                .file_name()
                .map(|s| s.to_string())
                .unwrap_or_else(|| file_name.clone());
            match field.bytes().await {
                Ok(b) => file_bytes = Some(b.to_vec()),
                Err(e) => {
                    return (
                        StatusCode::BAD_REQUEST,
                        Json(json!({"detail": e.to_string()})),
                    )
                        .into_response();
                }
            }
        }
    }
    let Some(bytes) = file_bytes else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "multipart field 'file' required"})),
        )
            .into_response();
    };
    let max_bytes: usize = std::env::var("BULK_IMPORT_MAX_UPLOAD_BYTES")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(10 * 1024 * 1024);
    if bytes.is_empty() || bytes.len() > max_bytes {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "Invalid or oversized upload"})),
        )
            .into_response();
    }
    if !(file_name.ends_with(".xlsx") || file_name.ends_with(".xlsm")) {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "Only .xlsx / .xlsm supported"})),
        )
            .into_response();
    }

    let job_id = format!("imp_{}", Uuid::new_v4().simple());
    let dir = uploads_root().join(&user.tenant_id).join(&job_id);
    if let Err(e) = tokio::fs::create_dir_all(&dir).await {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }
    let path = dir.join("upload.xlsx");
    if let Err(e) = tokio::fs::write(&path, &bytes).await {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }

    let row_count = count_xlsx_data_rows(&bytes).unwrap_or(0);
    let max_rows: i32 = std::env::var("BULK_IMPORT_MAX_ROWS_DEFAULT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(10_000);
    if row_count > max_rows {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": format!("Too many rows ({row_count} > {max_rows})")})),
        )
            .into_response();
    }

    let path_str = path.to_string_lossy().to_string();
    if let Err(e) = sqlx::query(
        r#"INSERT INTO bulk_import_jobs
           (id, tenant_id, entity_type, status, file_name, source_file_path,
            total_rows, processed_rows, success_count, rejected_count,
            created_by_user_id, cancel_requested, created_at, updated_at)
           VALUES ($1,$2,$3,'queued',$4,$5,$6,0,0,0,$7,false,NOW(),NOW())"#,
    )
    .bind(&job_id)
    .bind(&user.tenant_id)
    .bind(&entity)
    .bind(&file_name)
    .bind(&path_str)
    .bind(row_count)
    .bind(&user.id)
    .execute(&state.db)
    .await
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }

    let _ = state
        .kafka
        .publish(
            TOPIC_BULK_IMPORT,
            Some(&job_id),
            json!({
                "jobId": job_id,
                "tenantId": user.tenant_id,
                "entityType": entity,
                "actorUserId": user.id,
            }),
        )
        .await;

    (
        StatusCode::CREATED,
        Json(job_json(
            &job_id,
            &entity,
            "queued",
            &file_name,
            row_count,
            0,
            0,
            0,
            false,
            None,
            Some(&user.id),
        )),
    )
        .into_response()
}

fn count_xlsx_data_rows(bytes: &[u8]) -> anyhow::Result<i32> {
    use calamine::{Reader, Xlsx};
    let cursor = std::io::Cursor::new(bytes);
    let mut workbook = Xlsx::new(cursor)?;
    let range = match workbook.worksheet_range("Data") {
        Ok(r) => r,
        Err(_) => workbook
            .worksheet_range_at(0)
            .ok_or_else(|| anyhow::anyhow!("no sheet"))??,
    };
    let mut rows = 0i32;
    for (i, _) in range.rows().enumerate() {
        if i == 0 {
            continue; // header
        }
        rows += 1;
    }
    Ok(rows)
}

pub async fn cancel_import_job(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let _ = sqlx::query(
        r#"UPDATE bulk_import_jobs SET
            cancel_requested = true,
            status = CASE WHEN status = 'queued' THEN 'cancelled' ELSE status END,
            completed_at = CASE WHEN status = 'queued' THEN NOW() ELSE completed_at END,
            updated_at = NOW()
           WHERE id = $1 AND tenant_id = $2"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .execute(&state.db)
    .await;
    let row = sqlx::query_as::<
        _,
        (
            String,
            String,
            String,
            String,
            i32,
            i32,
            i32,
            i32,
            bool,
            Option<String>,
            Option<String>,
        ),
    >(
        r#"SELECT id, entity_type, status, file_name,
                  total_rows, processed_rows, success_count, rejected_count,
                  COALESCE(cancel_requested,false), error_message, created_by_user_id
           FROM bulk_import_jobs WHERE id = $1 AND tenant_id = $2"#,
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();
    match row {
        Some((id, et, st, fnm, tot, proc, suc, rej, cancel, err, by)) => Json(job_json(
            &id,
            &et,
            &st,
            &fnm,
            tot,
            proc,
            suc,
            rej,
            cancel,
            err.as_deref(),
            by.as_deref(),
        ))
        .into_response(),
        None => (
            StatusCode::NOT_FOUND,
            Json(json!({"detail":"Job not found"})),
        )
            .into_response(),
    }
}

pub async fn enqueue_import_job(
    State(state): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<serde_json::Value>,
) -> impl IntoResponse {
    let user = match require_staff(&state, &headers, &jar).await {
        Ok(u) => u,
        Err(e) => return e.into_response(),
    };
    let job_id = body
        .get("jobId")
        .and_then(|v| v.as_str())
        .unwrap_or("unknown");
    if let Err(e) = state
        .kafka
        .publish(
            TOPIC_BULK_IMPORT,
            Some(job_id),
            json!({"jobId": job_id, "actorUserId": user.id, "tenantId": user.tenant_id}),
        )
        .await
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": e.to_string()})),
        )
            .into_response();
    }
    Json(json!({"ok": true, "topic": TOPIC_BULK_IMPORT})).into_response()
}
