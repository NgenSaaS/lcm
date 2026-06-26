"""Background worker — poll queued bulk import jobs."""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.bulk_import.runner import run_import_job
from app.database import SessionLocal
from app.models import BulkImportJob

_log = logging.getLogger(__name__)

POLL_INTERVAL_SECONDS = 2.0


def claim_next_queued_job(db: Session) -> str | None:
    job = db.scalar(
        select(BulkImportJob)
        .where(BulkImportJob.status == "queued")
        .order_by(BulkImportJob.created_at.asc())
        .with_for_update(skip_locked=True)
        .limit(1)
    )
    if not job:
        return None
    job.status = "running"
    job.started_at = datetime.now(timezone.utc)
    job.updated_at = job.started_at
    db.commit()
    return job.id


def _poll_once() -> None:
    with SessionLocal() as db:
        job_id = claim_next_queued_job(db)
    if not job_id:
        return
    try:
        with SessionLocal() as db:
            run_import_job(db, job_id)
    except Exception:
        _log.exception("bulk import job %s failed", job_id)
        with SessionLocal() as db:
            job = db.get(BulkImportJob, job_id)
            if job and job.status not in ("completed", "failed"):
                job.status = "failed"
                job.error_message = "unexpected worker error"
                job.completed_at = datetime.now(timezone.utc)
                db.commit()


async def bulk_import_worker_loop() -> None:
    while True:
        try:
            await asyncio.to_thread(_poll_once)
        except Exception:
            _log.exception("bulk import worker poll failed")
        await asyncio.sleep(POLL_INTERVAL_SECONDS)
