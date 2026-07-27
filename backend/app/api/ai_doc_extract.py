"""AI document extraction MVP (BL/AWB → structured fields) with human review queue."""
from __future__ import annotations

import logging
import re
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.config import get_settings
from app.crud.ids import new_id
from app.database import get_db
from app.deps import StaffUser
from app.models.notifications import DocExtractJob
from app.services.audit import record_audit
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

_log = logging.getLogger(__name__)
router = APIRouter(prefix="/integrations/doc-extract", tags=["ai"])


class ReviewBody(BaseModel):
    approved: bool = Field(default=True)


def _heuristic_extract(text: str, filename: str) -> dict:
    """Fallback extractor when no LLM proxy is configured — regex/heuristic only."""
    upper = text.upper()
    bl = None
    m = re.search(r"\bB/?L[\s#:]*([A-Z0-9-]{6,})\b", upper)
    if m:
        bl = m.group(1)
    awb = None
    m2 = re.search(r"\b(\d{3}-\d{8})\b", text)
    if m2:
        awb = m2.group(1)
    return {
        "filename": filename,
        "billOfLading": bl,
        "awb": awb,
        "confidence": 0.35 if (bl or awb) else 0.1,
        "needsHumanReview": True,
        "extractor": "heuristic",
        "rawSnippet": text[:500],
    }


@router.post("")
async def create_doc_extract_job(
    user: StaffUser,
    db: Session = Depends(get_db),
    file: UploadFile = File(...),
):
    """Upload a document; returns extracted fields (heuristic or external LLM proxy)."""
    settings = get_settings()
    raw = await file.read()
    if len(raw) > 8_000_000:
        raise HTTPException(status_code=413, detail="File too large (max 8MB)")
    filename = file.filename or "document"
    text = ""
    try:
        text = raw.decode("utf-8", errors="ignore")
    except Exception:
        text = ""

    tid = get_current_tenant_id() or DEFAULT_TENANT_ID
    job = DocExtractJob(
        id=new_id(),
        tenant_id=tid,
        filename=filename,
        status="processing",
        created_by=user.id,
    )
    db.add(job)
    db.flush()

    result = None
    if settings.ai_doc_extract_enabled and (settings.ai_doc_extract_api_url or "").strip():
        try:
            import httpx

            with httpx.Client(timeout=60.0) as client:
                r = client.post(
                    settings.ai_doc_extract_api_url.strip(),
                    headers={
                        "Authorization": f"Bearer {(settings.ai_doc_extract_api_key or '').strip()}"
                    },
                    files={"file": (filename, raw, file.content_type or "application/octet-stream")},
                )
                if r.status_code < 400:
                    result = r.json()
                    if isinstance(result, dict):
                        result["extractor"] = "external"
                        result["needsHumanReview"] = True
        except Exception as e:
            _log.warning("External doc extract failed: %s", e)
            job.error = str(e)[:500]

    if result is None:
        result = _heuristic_extract(text, filename)

    job.result_json = result
    job.status = "needs_review"
    job.completed_at = datetime.now(timezone.utc)
    record_audit(
        db,
        action="ai.doc_extract",
        actor_user_id=user.id,
        resource_type="doc_extract_job",
        resource_id=job.id,
        metadata={"filename": filename, "extractor": result.get("extractor")},
    )
    db.commit()
    db.refresh(job)
    return {
        "id": job.id,
        "status": job.status,
        "filename": job.filename,
        "result": job.result_json,
        "error": job.error,
    }


@router.get("/{job_id}")
def get_doc_extract_job(job_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    job = db.get(DocExtractJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    tid = get_current_tenant_id() or DEFAULT_TENANT_ID
    if job.tenant_id != tid:
        raise HTTPException(status_code=404, detail="Job not found")
    return {
        "id": job.id,
        "status": job.status,
        "filename": job.filename,
        "result": job.result_json,
        "error": job.error,
    }


@router.post("/{job_id}/review")
def review_doc_extract_job(
    job_id: str,
    user: StaffUser,
    body: ReviewBody,
    db: Session = Depends(get_db),
):
    """Human review gate — mark extraction accepted or rejected."""
    approved = bool(body.approved)
    job = db.get(DocExtractJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    tid = get_current_tenant_id() or DEFAULT_TENANT_ID
    if job.tenant_id != tid:
        raise HTTPException(status_code=404, detail="Job not found")
    job.status = "approved" if approved else "rejected"
    job.completed_at = datetime.now(timezone.utc)
    record_audit(
        db,
        action="ai.doc_extract_review",
        actor_user_id=user.id,
        resource_type="doc_extract_job",
        resource_id=job.id,
        metadata={"approved": approved},
    )
    db.commit()
    db.refresh(job)
    return {
        "id": job.id,
        "status": job.status,
        "filename": job.filename,
        "result": job.result_json,
    }
