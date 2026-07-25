"""Run a bulk import job — update progress after each row."""
from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from openpyxl import Workbook
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.bulk_import.cache_invalidation import invalidate_caches_for_entity
from app.bulk_import.context import make_import_context
from app.bulk_import.definitions import EntityType, get_field_specs
from app.bulk_import.metrics import metrics
from app.bulk_import.processors import ROW_PROCESSORS
from app.bulk_import.queue import clear_cancelled_marker, is_job_cancelled
from app.bulk_import.reader import read_data_rows
from app.config import get_settings
from app.models import BulkImportJob

_log = logging.getLogger(__name__)

UPLOADS_ROOT = Path(__file__).resolve().parents[2] / "uploads" / "imports"


@dataclass
class Rejection:
    row_number: int
    data: dict[str, Any]
    remark: str


def job_dir(job_id: str, tenant_id: str | None = None) -> Path:
    from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

    tid = tenant_id or get_current_tenant_id() or DEFAULT_TENANT_ID
    return UPLOADS_ROOT / tid / job_id


def _write_rejections_xlsx(path: Path, entity_type: EntityType, rejections: list[Rejection]) -> None:
    specs = get_field_specs(entity_type)
    headers = ["rowNumber"] + [s.name for s in specs] + ["remark"]
    wb = Workbook()
    ws = wb.active
    ws.title = "Rejections"
    ws.append(headers)
    for rej in rejections:
        row = [rej.row_number] + [rej.data.get(s.name) for s in specs] + [rej.remark]
        ws.append(row)
    path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(path)


def _job_to_api(job: BulkImportJob) -> dict[str, Any]:
    progress = 0
    if job.total_rows > 0:
        progress = round(100 * job.processed_rows / job.total_rows)
    return {
        "id": job.id,
        "entityType": job.entity_type,
        "status": job.status,
        "fileName": job.file_name,
        "totalRows": job.total_rows,
        "processedRows": job.processed_rows,
        "successCount": job.success_count,
        "rejectedCount": job.rejected_count,
        "progressPercent": progress,
        "hasRejections": bool(job.rejection_file_path) or job.rejected_count > 0,
        "cancelRequested": bool(job.cancel_requested),
        "errorMessage": job.error_message,
        "createdByUserId": job.created_by_user_id,
        "createdAt": job.created_at,
        "updatedAt": job.updated_at,
        "startedAt": job.started_at,
        "completedAt": job.completed_at,
    }


def _job_cancelled(db: Session, job: BulkImportJob) -> bool:
    if job.status == "cancelled" or is_job_cancelled(job.id):
        return True
    cancel = db.scalar(select(BulkImportJob.cancel_requested).where(BulkImportJob.id == job.id))
    if cancel:
        job.cancel_requested = True
        return True
    return bool(job.cancel_requested)


def _finalize_cancelled_job(db: Session, job: BulkImportJob, started: float) -> dict[str, Any]:
    job.status = "cancelled"
    job.error_message = "Cancelled by user"
    job.completed_at = datetime.now(timezone.utc)
    job.updated_at = job.completed_at
    db.commit()
    db.refresh(job)
    clear_cancelled_marker(job.id)
    metrics.record_completion(
        success_count=job.success_count,
        rejected_count=job.rejected_count,
        duration_ms=int((time.monotonic() - started) * 1000),
        cancelled=True,
    )
    return _job_to_api(job)


def run_import_job(
    db: Session,
    job_id: str,
    *,
    sync_mode: bool = False,
    batch_size: int | None = None,
) -> dict[str, Any]:
    settings = get_settings()
    batch = max(1, batch_size or settings.bulk_import_worker_batch_size_default)
    row_delay = max(0.0, settings.bulk_import_row_delay_seconds)
    sync_timeout = max(1, settings.bulk_import_sync_timeout_seconds)
    _ = batch  # reserved for future staged commits; processors commit per row today

    job = db.get(BulkImportJob, job_id)
    if not job:
        raise ValueError("job not found")

    if job.status in ("completed", "failed", "cancelled"):
        return _job_to_api(job)

    entity_type: EntityType = job.entity_type  # type: ignore[assignment]
    processor = ROW_PROCESSORS.get(entity_type)
    if not processor:
        job.status = "failed"
        job.error_message = f"unknown entity type: {entity_type}"
        job.completed_at = datetime.now(timezone.utc)
        db.commit()
        metrics.record_completion(0, 0, 0, failed=True)
        return _job_to_api(job)

    started = time.monotonic()
    now = datetime.now(timezone.utc)
    if job.status == "queued":
        job.status = "running"
        job.started_at = now
        job.updated_at = now
        db.commit()

    if _job_cancelled(db, job):
        return _finalize_cancelled_job(db, job, started)

    rejections: list[Rejection] = []
    try:
        rows = read_data_rows(job.source_file_path, entity_type)
        if job.total_rows == 0:
            job.total_rows = len(rows)
            db.commit()
    except Exception as e:
        job.status = "failed"
        job.error_message = str(e)
        job.completed_at = datetime.now(timezone.utc)
        job.updated_at = job.completed_at
        db.commit()
        metrics.record_completion(0, 0, int((time.monotonic() - started) * 1000), failed=True)
        return _job_to_api(job)

    import_ctx = make_import_context(db)

    for row in rows:
        if sync_mode and (time.monotonic() - started) > sync_timeout:
            job.status = "failed"
            job.error_message = f"Sync import exceeded {sync_timeout}s timeout"
            job.completed_at = datetime.now(timezone.utc)
            job.updated_at = job.completed_at
            db.commit()
            metrics.record_completion(
                job.success_count,
                job.rejected_count,
                int((time.monotonic() - started) * 1000),
                failed=True,
            )
            return _job_to_api(job)

        if _job_cancelled(db, job):
            return _finalize_cancelled_job(db, job, started)

        row_num = int(row.get("__rowNumber") or 0)
        try:
            processor(import_ctx, row)
            job.success_count += 1
        except Exception as e:
            db.rollback()
            job = db.get(BulkImportJob, job_id)
            if not job:
                raise ValueError("job not found") from e
            job.rejected_count += 1
            rejections.append(Rejection(row_number=row_num, data=row, remark=str(e)))

        job.processed_rows += 1
        job.updated_at = datetime.now(timezone.utc)
        db.commit()

        if row_delay > 0 and not sync_mode:
            time.sleep(row_delay)

    job = db.get(BulkImportJob, job_id)
    if not job:
        raise ValueError("job not found")

    if rejections:
        rej_path = job_dir(job_id, job.tenant_id) / "rejections.xlsx"
        _write_rejections_xlsx(rej_path, entity_type, rejections)
        job.rejection_file_path = str(rej_path)

    job.status = "completed"
    job.completed_at = datetime.now(timezone.utc)
    job.updated_at = job.completed_at
    try:
        from app.services.audit import record_audit

        record_audit(
            db,
            action="import.complete",
            actor_user_id=job.created_by_user_id,
            tenant_id=job.tenant_id,
            resource_type="import_job",
            resource_id=job.id,
            metadata={
                "status": "completed",
                "successCount": job.success_count,
                "rejectedCount": job.rejected_count,
            },
        )
    except Exception:
        pass
    db.commit()
    db.refresh(job)

    invalidate_caches_for_entity(entity_type)
    clear_cancelled_marker(job_id)
    metrics.record_completion(
        success_count=job.success_count,
        rejected_count=job.rejected_count,
        duration_ms=int((time.monotonic() - started) * 1000),
    )
    return _job_to_api(job)
