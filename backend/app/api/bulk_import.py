"""Bulk Excel import API."""
from __future__ import annotations

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy.orm import Session

from app.api.list_params import list_pagination_params, run_list_page
from app.bulk_import.definitions import ENTITY_TYPES, normalize_entity_type
from app.bulk_import.templates import build_template_workbook, template_filename
from app.config import get_settings
from app.crud import bulk_import as bulk_import_crud
from app.database import get_db
from app.deps import BulkImportUser, require_module
from app.services.audit import audit_from_request
from app.services.entitlements import assert_feature, assert_subscription_active

router = APIRouter(dependencies=[Depends(require_module("bulk_import"))])


@router.get("/templates/{entity_type}")
def download_template(entity_type: str, _user: BulkImportUser):
    try:
        et = normalize_entity_type(entity_type)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)) from e
    buf = build_template_workbook(et)
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{template_filename(et)}"'},
    )


@router.get("/metrics")
def import_job_metrics(_user: BulkImportUser):
    return bulk_import_crud.get_import_metrics()


@router.post("/upload", status_code=status.HTTP_201_CREATED)
async def upload_import_file(
    request: Request,
    _user: BulkImportUser,
    db: Session = Depends(get_db),
    entityType: str = Query(..., description=f"One of: {', '.join(ENTITY_TYPES)}"),
    file: UploadFile = File(...),
):
    assert_subscription_active(db)
    assert_feature(db, "bulk_import")
    if not file.filename or not file.filename.lower().endswith((".xlsx", ".xlsm")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Upload an Excel file (.xlsx)",
        )
    data = await file.read()
    if not data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="File is empty")
    max_bytes = get_settings().bulk_import_max_upload_bytes
    if len(data) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File exceeds maximum size ({max_bytes // (1024 * 1024)} MB)",
        )
    bulk_import_crud.ensure_uploads_root()
    try:
        job, _ran_sync = bulk_import_crud.create_import_job(
            db,
            entity_type=entityType,
            file_name=file.filename,
            file_bytes=data,
            created_by_user_id=_user.id,
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)) from e
    job_id = job.get("id") if isinstance(job, dict) else getattr(job, "id", None)
    audit_from_request(
        db,
        request,
        action="import.create",
        actor_user_id=_user.id,
        resource_type="import_job",
        resource_id=str(job_id) if job_id else None,
        metadata={"entityType": entityType},
        commit=True,
    )
    return job


@router.get("")
def list_import_jobs(
    _user: BulkImportUser,
    db: Session = Depends(get_db),
    pagination: tuple[int, int, str | None] = Depends(list_pagination_params),
):
    limit, offset, _cursor = pagination
    return run_list_page(
        lambda: bulk_import_crud.list_import_jobs_page(db, limit=limit, offset=offset)
    )


@router.get("/{job_id}")
def get_import_job(job_id: str, _user: BulkImportUser, db: Session = Depends(get_db)):
    row = bulk_import_crud.get_import_job(db, job_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    return row


@router.post("/{job_id}/cancel")
def cancel_import_job(job_id: str, _user: BulkImportUser, db: Session = Depends(get_db)):
    row = bulk_import_crud.cancel_import_job(db, job_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    return row


@router.get("/{job_id}/rejections")
def download_rejections(job_id: str, _user: BulkImportUser, db: Session = Depends(get_db)):
    path = bulk_import_crud.get_rejection_file_path(db, job_id)
    if not path:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No rejection file")
    return FileResponse(
        path,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        filename=f"import_rejections_{job_id}.xlsx",
    )
