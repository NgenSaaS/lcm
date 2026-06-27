"""Housekeeping: stuck jobs and old upload files."""
from __future__ import annotations

import logging
import shutil
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.bulk_import.runner import UPLOADS_ROOT, job_dir
from app.config import get_settings
from app.models import BulkImportJob

_log = logging.getLogger(__name__)


def recover_stuck_jobs(db: Session) -> int:
    """Mark long-running jobs as failed (worker crash recovery)."""
    settings = get_settings()
    cutoff = datetime.now(timezone.utc) - timedelta(minutes=settings.bulk_import_stuck_job_minutes)
    rows = list(
        db.scalars(
            select(BulkImportJob).where(
                BulkImportJob.status == "running",
                BulkImportJob.updated_at < cutoff,
            )
        ).all()
    )
    count = 0
    for job in rows:
        job.status = "failed"
        job.error_message = "Job timed out (stuck recovery)"
        job.completed_at = datetime.now(timezone.utc)
        job.updated_at = job.completed_at
        count += 1
    if count:
        db.commit()
        _log.warning("Recovered %s stuck bulk import job(s)", count)
    return count


def cleanup_old_import_files(db: Session) -> int:
    """Remove upload folders for completed/failed jobs older than retention days."""
    settings = get_settings()
    cutoff = datetime.now(timezone.utc) - timedelta(days=settings.bulk_import_file_retention_days)
    rows = list(
        db.scalars(
            select(BulkImportJob).where(
                BulkImportJob.status.in_(("completed", "failed", "cancelled")),
                BulkImportJob.completed_at.isnot(None),
                BulkImportJob.completed_at < cutoff,
            )
        ).all()
    )
    removed = 0
    for job in rows:
        folder = job_dir(job.id)
        if folder.is_dir():
            shutil.rmtree(folder, ignore_errors=True)
            removed += 1
        if job.rejection_file_path:
            rej = Path(job.rejection_file_path)
            if rej.is_file() and rej.parent != folder:
                rej.unlink(missing_ok=True)
    if removed:
        _log.info("Cleaned %s bulk import upload folder(s)", removed)
    return removed


def run_maintenance(db: Session) -> dict[str, int]:
    return {
        "stuckRecovered": recover_stuck_jobs(db),
        "foldersCleaned": cleanup_old_import_files(db),
    }
