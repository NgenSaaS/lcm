//! Postgres process_job tests with FakeLlm (skip unless DATABASE_URL + migrated schema).

use lcm_doc_extract::{load_job_files, process_job_with, ExtractConfig, FakeLlm, FileRow, JobRow};
use sqlx::PgPool;
use std::path::PathBuf;
use uuid::Uuid;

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

async fn seed_job(pool: &PgPool, bytes: &[u8], name: &str) -> Option<(String, String, PathBuf)> {
    let tag = &Uuid::new_v4().simple().to_string()[..10];
    let tenant = format!("t_pj_{tag}");
    let job = format!("dxj_{tag}");
    let file = format!("dxf_{tag}");
    sqlx::query("INSERT INTO tenants (id, slug, name, created_at) VALUES ($1,$2,$3,NOW())")
        .bind(&tenant)
        .bind(format!("pj-{tag}"))
        .bind("process job")
        .execute(pool)
        .await
        .ok()?;
    let dir = std::env::temp_dir().join(format!("lcm-pj-{tag}"));
    std::fs::create_dir_all(&dir).ok()?;
    let path = dir.join(name);
    std::fs::write(&path, bytes).ok()?;
    sqlx::query(
        r#"INSERT INTO doc_extract_jobs (id, tenant_id, filename, status, storage_dir, file_count, progress_percent, created_at)
           VALUES ($1,$2,$3,'queued',$4,1,0,NOW())"#,
    )
    .bind(&job)
    .bind(&tenant)
    .bind(name)
    .bind(dir.to_string_lossy().as_ref())
    .execute(pool)
    .await
    .ok()?;
    sqlx::query(
        r#"INSERT INTO doc_extract_files (id, job_id, tenant_id, filename, content_type, source_path, status, byte_size)
           VALUES ($1,$2,$3,$4,'image/png',$5,'pending',$6)"#,
    )
    .bind(&file)
    .bind(&job)
    .bind(&tenant)
    .bind(name)
    .bind(path.to_string_lossy().as_ref())
    .bind(bytes.len() as i64)
    .execute(pool)
    .await
    .ok()?;
    Some((tenant, job, dir))
}

#[tokio::test]
async fn process_job_fake_llm_needs_review_no_enquiry() {
    let Some(pool) = pool_or_skip().await else {
        return;
    };
    let Some((tenant, job, _dir)) = seed_job(&pool, b"\x89PNG", "scan.png").await else {
        return;
    };
    let before: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM enquiries WHERE tenant_id = $1")
        .bind(&tenant)
        .fetch_one(&pool)
        .await
        .unwrap_or(0);
    let mut cfg = ExtractConfig::from_env();
    cfg.text_density_min = 0;
    process_job_with(&pool, &job, &cfg, &FakeLlm::fixture())
        .await
        .unwrap();
    let (JobRow { status, .. }, files): (JobRow, Vec<FileRow>) =
        load_job_files(&pool, &tenant, &job).await.unwrap();
    assert_eq!(status, "needs_review");
    assert_eq!(files[0].status, "needs_review");
    assert_eq!(
        files[0].result_json.as_ref().unwrap()["customerCompanyName"],
        "Acme Freight"
    );
    let after: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM enquiries WHERE tenant_id = $1")
        .bind(&tenant)
        .fetch_one(&pool)
        .await
        .unwrap_or(0);
    assert_eq!(after, before);
}

#[tokio::test]
async fn process_job_fake_llm_error_fails() {
    let Some(pool) = pool_or_skip().await else {
        return;
    };
    let Some((tenant, job, _)) = seed_job(&pool, b"\x89PNG", "scan.png").await else {
        return;
    };
    let mut cfg = ExtractConfig::from_env();
    cfg.text_density_min = 0;
    process_job_with(&pool, &job, &cfg, &FakeLlm::fail("LLM timed out after 25s"))
        .await
        .unwrap();
    let (job_row, files) = load_job_files(&pool, &tenant, &job).await.unwrap();
    assert_eq!(job_row.status, "failed");
    assert_eq!(files[0].status, "failed");
    assert!(files[0]
        .error
        .as_deref()
        .unwrap_or("")
        .contains("timed out"));
}

#[tokio::test]
#[ignore]
async fn live_llm_optional_nightly() {
    if std::env::var("INBOUND_LLM_API_KEY")
        .unwrap_or_default()
        .is_empty()
        || std::env::var("INBOUND_LLM_API_URL")
            .unwrap_or_default()
            .is_empty()
    {
        return;
    }
    let cfg = ExtractConfig::from_env();
    let out = lcm_doc_extract::extract_bytes(&cfg, "note.png", b"\x89PNG", "image/png").await;
    assert!(out.error.is_some() || out.result_json.is_object());
}
