"""Background worker — Redis queue + DB fallback + maintenance."""
from __future__ import annotations

import asyncio
import logging
import time
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.bulk_import.maintenance import run_maintenance
from app.bulk_import.metrics import metrics
from app.bulk_import.queue import dequeue_import_job, is_job_cancelled
from app.bulk_import.runner import run_import_job
from app.config import get_settings
from app.crud.settings import get_bulk_import_worker_batch_size
from app.database import SessionLocal
from app.models import BulkImportJob
from app.redis_cache import get_redis

_log = logging.getLogger(__name__)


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


def _update_queue_depth() -> None:
    try:
        depth = get_redis().llen(get_settings().bulk_import_redis_queue_key)
        metrics.set_queue_depth(int(depth or 0))
    except Exception:
        pass


def process_import_job(job_id: str, *, use_worker_pool: bool = False) -> None:
    if is_job_cancelled(job_id):
        with SessionLocal() as db:
            job = db.get(BulkImportJob, job_id)
            if job and job.status == "queued":
                job.status = "cancelled"
                job.cancel_requested = True
                job.completed_at = datetime.now(timezone.utc)
                job.updated_at = job.completed_at
                db.commit()
        return

    session_factory = SessionLocal
    batch_size = None
    if use_worker_pool:
        from app.bulk_import.db import WorkerSessionLocal

        session_factory = WorkerSessionLocal
        with SessionLocal() as db:
            batch_size = get_bulk_import_worker_batch_size(db)

    from app.tenant_context import apply_rls_session, clear_tenant_context, set_tenant_context

    try:
        with session_factory() as db:
            job = db.get(BulkImportJob, job_id)
            if job and job.tenant_id:
                set_tenant_context(tenant_id=job.tenant_id)
                try:
                    apply_rls_session(db, job.tenant_id)
                except Exception:
                    pass
                if batch_size is None:
                    batch_size = get_bulk_import_worker_batch_size(db, job.tenant_id)
            run_import_job(db, job_id, batch_size=batch_size)
    except Exception as exc:
        _log.exception("bulk import job %s failed", job_id)
        with SessionLocal() as db:
            job = db.get(BulkImportJob, job_id)
            if job and job.status not in ("completed", "failed", "cancelled"):
                job.status = "failed"
                job.error_message = f"unexpected worker error: {exc}"[:500]
                job.completed_at = datetime.now(timezone.utc)
                db.commit()
                metrics.record_completion(0, 0, 0, failed=True)
    finally:
        clear_tenant_context()


def _poll_once(*, use_worker_pool: bool = False) -> bool:
    """Returns True if a job was processed."""
    settings = get_settings()
    _update_queue_depth()
    job_id = dequeue_import_job(timeout_seconds=settings.bulk_import_worker_poll_seconds)
    if not job_id:
        with SessionLocal() as db:
            job_id = claim_next_queued_job(db)
    if not job_id:
        return False
    process_import_job(job_id, use_worker_pool=use_worker_pool)
    return True


def _maintenance_once() -> None:
    with SessionLocal() as db:
        run_maintenance(db)


async def bulk_import_worker_loop(*, use_worker_pool: bool = False) -> None:
    settings = get_settings()
    last_maintenance = 0.0
    while True:
        try:
            processed = await asyncio.to_thread(_poll_once, use_worker_pool=use_worker_pool)
            if not processed:
                now = time.monotonic()
                if now - last_maintenance >= settings.bulk_import_maintenance_interval_seconds:
                    await asyncio.to_thread(_maintenance_once)
                    last_maintenance = now
        except Exception:
            _log.exception("bulk import worker poll failed")
        await asyncio.sleep(settings.bulk_import_worker_poll_seconds)
