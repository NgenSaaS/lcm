"""Run a bulk import job — update progress after each row."""
from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from openpyxl import Workbook
from sqlalchemy.orm import Session

from app.bulk_import.context import make_import_context
from app.bulk_import.definitions import EntityType, get_field_specs
from app.bulk_import.processors import ROW_PROCESSORS
from app.bulk_import.reader import read_data_rows
from app.models import BulkImportJob

_log = logging.getLogger(__name__)

UPLOADS_ROOT = Path(__file__).resolve().parents[2] / "uploads" / "imports"


@dataclass
class Rejection:
    row_number: int
    data: dict[str, Any]
    remark: str


def job_dir(job_id: str) -> Path:
    return UPLOADS_ROOT / job_id


def _write_rejections_xlsx(path: Path, entity_type: EntityType, rejections: list[Rejection]) -> None:
    specs = get_field_specs(entity_type)
    headers = [s.name for s in specs] + ["remark"]
    wb = Workbook()
    ws = wb.active
    ws.title = "Rejections"
    ws.append(headers)
    for rej in rejections:
        row = [rej.data.get(s.name) for s in specs] + [rej.remark]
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
        "hasRejections": bool(job.rejection_file_path),
        "errorMessage": job.error_message,
        "createdByUserId": job.created_by_user_id,
        "createdAt": job.created_at,
        "updatedAt": job.updated_at,
        "startedAt": job.started_at,
        "completedAt": job.completed_at,
    }


def run_import_job(db: Session, job_id: str) -> dict[str, Any]:
    job = db.get(BulkImportJob, job_id)
    if not job:
        raise ValueError("job not found")

    entity_type: EntityType = job.entity_type  # type: ignore[assignment]
    processor = ROW_PROCESSORS.get(entity_type)
    if not processor:
        job.status = "failed"
        job.error_message = f"unknown entity type: {entity_type}"
        job.completed_at = datetime.now(timezone.utc)
        db.commit()
        return _job_to_api(job)

    now = datetime.now(timezone.utc)
    if job.status == "queued":
        job.status = "running"
        job.started_at = now
        job.updated_at = now
        db.commit()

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
        return _job_to_api(job)

    import_ctx = make_import_context(db)

    for row in rows:
        row_num = int(row.get("__rowNumber") or 0)
        try:
            processor(import_ctx, row)
            job.success_count += 1
        except Exception as e:
            job.rejected_count += 1
            rejections.append(Rejection(row_number=row_num, data=row, remark=str(e)))
        job.processed_rows += 1
        job.updated_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(job)

    if rejections:
        rej_path = job_dir(job_id) / "rejections.xlsx"
        _write_rejections_xlsx(rej_path, entity_type, rejections)
        job.rejection_file_path = str(rej_path)

    job.status = "completed"
    job.completed_at = datetime.now(timezone.utc)
    job.updated_at = job.completed_at
    db.commit()
    db.refresh(job)
    return _job_to_api(job)
