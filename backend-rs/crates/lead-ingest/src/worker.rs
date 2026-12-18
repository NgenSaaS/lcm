//! Job worker: claims due jobs with a lease, runs the pipeline, retries transient failures with
//! exponential backoff and dead-letters permanent ones. Several workers (and several service
//! replicas) can run concurrently — claims use `FOR UPDATE SKIP LOCKED`, leases expire if a
//! process dies mid-job, and the pipeline is idempotent.

use crate::db::{self, ClaimedJob};
use crate::pipeline::{self, Ctx, Outcome, ProcessError};
use std::time::Duration;
use tokio::sync::watch;

/// Process one claimed job and settle it. Returns the outcome label for metrics/logs.
pub async fn run_job(ctx: &Ctx, job: &ClaimedJob) -> String {
    let result = pipeline::process(ctx, &job.message_id).await;
    let label = match &result {
        Ok(o) => outcome_label(o).to_string(),
        Err(ProcessError::Transient(_)) => "transient_error".into(),
        Err(ProcessError::Permanent(_)) => "permanent_error".into(),
    };
    metrics::counter!("lead_ingest_jobs_total", "outcome" => label.clone()).increment(1);
    let settle = match result {
        Ok(_) => db::complete_job(&ctx.db, &job.job_id).await,
        Err(ProcessError::Transient(e)) if job.attempts < job.max_attempts => {
            tracing::warn!(message_id = %job.message_id, attempt = job.attempts, error = %format!("{e:#}"), "job failed; will retry");
            db::retry_job(&ctx.db, job, &format!("{e:#}")).await
        }
        Err(ProcessError::Transient(e)) | Err(ProcessError::Permanent(e)) => {
            tracing::error!(message_id = %job.message_id, attempt = job.attempts, error = %format!("{e:#}"), "job dead-lettered");
            db::dead_letter(&ctx.db, job, &format!("{e:#}")).await
        }
    };
    if let Err(e) = settle {
        // The lease will expire and the job will be reclaimed; the pipeline is idempotent.
        tracing::error!(job_id = %job.job_id, error = %format!("{e:#}"), "could not settle job");
    }
    label
}

pub fn outcome_label(o: &Outcome) -> &'static str {
    match o {
        Outcome::ChannelVerified => "channel_verified",
        Outcome::Rejected(_) => "rejected",
        Outcome::Ignored(_) => "ignored",
        Outcome::DraftCreated {
            duplicate: true, ..
        } => "duplicate",
        Outcome::DraftCreated { .. } => "draft_created",
        Outcome::FollowUpLinked { .. } => "follow_up_linked",
        Outcome::NeedsReview(_) => "needs_review",
        Outcome::AlreadyProcessed(_) => "already_processed",
    }
}

/// Claim and run due jobs once (used by the loop and by tests). Returns jobs processed.
pub async fn drain_once(
    ctx: &Ctx,
    worker_id: &str,
    lease_secs: i64,
    batch: i64,
) -> anyhow::Result<usize> {
    let jobs = db::claim_jobs(&ctx.db, worker_id, lease_secs, batch).await?;
    let n = jobs.len();
    let mut set = tokio::task::JoinSet::new();
    for job in jobs {
        let ctx = ctx.clone();
        set.spawn(async move { run_job(&ctx, &job).await });
    }
    while set.join_next().await.is_some() {}
    Ok(n)
}

pub async fn run(
    ctx: Ctx,
    worker_id: String,
    lease_secs: i64,
    concurrency: usize,
    mut stop: watch::Receiver<bool>,
) {
    let mut last_purge = std::time::Instant::now() - Duration::from_secs(3600);
    let retention_days: i32 = std::env::var("LEAD_INGEST_RETENTION_DAYS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(180);
    tracing::info!(%worker_id, concurrency, "lead-ingest worker started");
    loop {
        if *stop.borrow() {
            break;
        }
        let idle = match drain_once(&ctx, &worker_id, lease_secs, concurrency as i64).await {
            Ok(0) => true,
            Ok(_) => false,
            Err(e) => {
                tracing::error!(error = %format!("{e:#}"), "claim failed");
                true
            }
        };
        if last_purge.elapsed() > Duration::from_secs(3600) {
            last_purge = std::time::Instant::now();
            match db::purge_older_than(&ctx.db, retention_days).await {
                Ok(n) if n > 0 => tracing::info!(purged = n, retention_days, "retention purge"),
                Err(e) => tracing::warn!(error = %format!("{e:#}"), "retention purge failed"),
                _ => {}
            }
        }
        if idle {
            tokio::select! {
                _ = tokio::time::sleep(Duration::from_millis(750)) => {}
                _ = stop.changed() => {}
            }
        }
    }
    tracing::info!(%worker_id, "lead-ingest worker stopped");
}
