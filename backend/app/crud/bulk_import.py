"""Bulk import job CRUD."""
from __future__ import annotations

import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.bulk_import.definitions import EntityType, normalize_entity_type
from app.bulk_import.metrics import metrics
from app.bulk_import.queue import enqueue_import_job, mark_job_cancelled
from app.bulk_import.reader import read_data_rows
from app.bulk_import.runner import UPLOADS_ROOT, _job_to_api, job_dir, run_import_job
from app.config import get_settings
from app.crud.ids import new_id
from app.crud.pagination import PaginatedList, clamp_limit
from app.crud.settings import (
    get_bulk_import_max_rows,
    get_bulk_import_sync_limit,
    get_bulk_import_worker_batch_size,
)
from app.models import BulkImportJob
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id, with_tenant_filter


def _tid() -> str:
    return get_current_tenant_id() or DEFAULT_TENANT_ID


def _owned_job(db: Session, job_id: str) -> BulkImportJob | None:
    job = db.get(BulkImportJob, job_id)
    if not job or job.tenant_id != _tid():
        return None
    return job


def create_import_job(
    db: Session,
    *,
    entity_type: str,
    file_name: str,
    file_bytes: bytes,
    created_by_user_id: str | None,
) -> tuple[dict[str, Any], bool]:
    """
    Persist upload and create job row.
    Returns (job_api_dict, ran_sync) — when ran_sync is True the job was processed inline.
    """
    settings = get_settings()
    if len(file_bytes) > settings.bulk_import_max_upload_bytes:
        max_mb = settings.bulk_import_max_upload_bytes // (1024 * 1024)
        raise ValueError(f"File exceeds maximum upload size ({max_mb} MB)")

    et: EntityType = normalize_entity_type(entity_type)
    job_id = new_id()
    tid = _tid()
    dest = job_dir(job_id, tid)
    dest.mkdir(parents=True, exist_ok=True)
    source_path = dest / "upload.xlsx"
    source_path.write_bytes(file_bytes)

    try:
        rows = read_data_rows(source_path, et)
    except Exception as e:
        shutil.rmtree(dest, ignore_errors=True)
        raise ValueError(str(e)) from e

    max_rows = get_bulk_import_max_rows(db)
    if len(rows) > max_rows:
        shutil.rmtree(dest, ignore_errors=True)
        raise ValueError(f"File has {len(rows)} rows; maximum allowed is {max_rows}")

    sync_limit = get_bulk_import_sync_limit(db)
    run_sync = len(rows) <= sync_limit
    now = datetime.now(timezone.utc)

    job = BulkImportJob(
        id=job_id,
        tenant_id=tid,        entity_type=et,
        status="running" if run_sync else "queued",
        file_name=file_name,
        source_file_path=str(source_path),
        total_rows=len(rows),
        created_by_user_id=created_by_user_id,
        started_at=now if run_sync else None,
        created_at=now,
        updated_at=now,
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    if run_sync:
        batch_size = get_bulk_import_worker_batch_size(db)
        result = run_import_job(db, job_id, sync_mode=True, batch_size=batch_size)
        return result, True

    enqueue_import_job(job_id)
    return _job_to_api(job), False


def cancel_import_job(db: Session, job_id: str) -> dict[str, Any] | None:
    job = _owned_job(db, job_id)
    if not job:
        return None
    if job.status in ("completed", "failed", "cancelled"):
        return _job_to_api(job)

    job.cancel_requested = True
    job.updated_at = datetime.now(timezone.utc)
    if job.status == "queued":
        job.status = "cancelled"
        job.completed_at = datetime.now(timezone.utc)
        job.error_message = "Cancelled before processing"
    mark_job_cancelled(job_id)
    db.commit()
    db.refresh(job)
    return _job_to_api(job)


def get_import_job(db: Session, job_id: str) -> dict[str, Any] | None:
    job = _owned_job(db, job_id)
    if not job:
        return None
    return _job_to_api(job)


def get_import_metrics() -> dict[str, Any]:
    return metrics.snapshot()


def list_import_jobs_page(
    db: Session,
    *,
    limit: int,
    offset: int = 0,
) -> PaginatedList:
    limit = clamp_limit(limit)
    tid = _tid()
    total = int(
        db.scalar(
            with_tenant_filter(select(func.count()).select_from(BulkImportJob), BulkImportJob, tid)
        )
        or 0
    )
    rows = list(
        db.scalars(
            with_tenant_filter(
                select(BulkImportJob)
                .order_by(BulkImportJob.created_at.desc(), BulkImportJob.id.desc())
                .offset(offset)
                .limit(limit),
                BulkImportJob,
                tid,
            )
        ).all()
    )
    items = [_job_to_api(r) for r in rows]
    has_more = offset + len(items) < total
    return {
        "items": items,
        "total": total,
        "limit": limit,
        "offset": offset,
        "hasMore": has_more,
        "nextCursor": None,
    }


def get_rejection_file_path(db: Session, job_id: str) -> Path | None:
    job = _owned_job(db, job_id)
    if not job or not job.rejection_file_path:
        return None
    p = Path(job.rejection_file_path)
    if not p.is_file():
        return None
    return p


def ensure_uploads_root() -> None:
    UPLOADS_ROOT.mkdir(parents=True, exist_ok=True)
