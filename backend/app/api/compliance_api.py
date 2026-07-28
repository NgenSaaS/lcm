"""Compliance toolkit APIs (validators, HS search, readiness, pack PDF)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import StaffUser, require_module
from app.models.enquiry import Enquiry
from app.services import compliance_toolkit as ct
from app.services import customs_partner as cp
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

router = APIRouter(
    prefix="/compliance",
    tags=["compliance"],
    dependencies=[Depends(require_module("compliance_toolkit"))],
)


class ValidateBody(BaseModel):
    gstin: str | None = None
    iec: str | None = None

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class ReadinessQuery(BaseModel):
    direction: str = "import"
    mode: str = "sea"
    dangerous_goods: bool = Field(default=False, alias="dangerousGoods")

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class ApplyChecklistBody(BaseModel):
    job_id: str | None = Field(default=None, alias="jobId")
    direction: str | None = None
    mode: str | None = None

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


def _tid() -> str:
    return get_current_tenant_id() or DEFAULT_TENANT_ID


def _owned_enquiry(db: Session, enquiry_id: str) -> Enquiry:
    row = db.get(Enquiry, enquiry_id)
    if not row or row.tenant_id != _tid():
        raise HTTPException(status_code=404, detail="Enquiry not found")
    return row


@router.post("/validate")
def validate_ids(body: ValidateBody, _user: StaffUser, db: Session = Depends(get_db)):
    gst = ct.validate_gstin(body.gstin)
    iec = ct.validate_iec(body.iec)
    strict = ct.strict_validation_enabled(db)
    return {
        "gstin": gst,
        "iec": iec,
        "strict": strict,
        "blocksSave": strict and ((body.gstin and not gst["ok"]) or (body.iec and not iec["ok"])),
    }


@router.get("/hs-codes")
def hs_codes(
    _user: StaffUser,
    q: str | None = Query(None),
    limit: int = Query(20, ge=1, le=50),
):
    return {"items": ct.search_hs_codes(q, limit=limit)}


@router.get("/readiness")
def readiness(
    _user: StaffUser,
    direction: str = Query("import"),
    mode: str = Query("sea"),
    dangerous_goods: bool = Query(False, alias="dangerousGoods"),
):
    matrix = ct.readiness_matrix(direction=direction, mode=mode, dangerous_goods=dangerous_goods)
    dg = ct.dg_prompts(dangerous_goods=dangerous_goods, un_number=None, imo_class=None)
    return {**matrix, "dg": dg}


@router.get("/enquiries/{enquiry_id}/readiness")
def enquiry_readiness(enquiry_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    enq = _owned_enquiry(db, enquiry_id)
    direction = ct.infer_direction_from_enquiry(enq)
    mode = ct.infer_mode_from_enquiry(enq)
    matrix = ct.readiness_matrix(
        direction=direction, mode=mode, dangerous_goods=bool(enq.dangerous_goods)
    )
    dg = ct.dg_prompts(
        dangerous_goods=bool(enq.dangerous_goods),
        un_number=enq.un_number,
        imo_class=enq.imo_class,
    )
    return {
        **matrix,
        "enquiryId": enq.id,
        "dg": dg,
        "hsCode": enq.hs_code,
        "gstTaxId": enq.gst_tax_id,
    }


@router.post("/enquiries/{enquiry_id}/apply-checklist")
def apply_checklist_to_job(
    enquiry_id: str,
    body: ApplyChecklistBody,
    user: StaffUser,
    db: Session = Depends(get_db),
):
    enq = _owned_enquiry(db, enquiry_id)
    job = cp.get_owned_job(db, body.job_id) if body.job_id else None
    if not job:
        job = cp.find_job_for_enquiry(db, enquiry_id)
    if not job:
        try:
            job = cp.create_job(
                db,
                direction=body.direction or ct.infer_direction_from_enquiry(enq),
                enquiry_id=enquiry_id,
                actor_user_id=user.id,
            )
        except (LookupError, ValueError) as e:
            raise HTTPException(status_code=400, detail=str(e)) from e
    direction = body.direction or ct.infer_direction_from_enquiry(enq)
    mode = body.mode or ct.infer_mode_from_enquiry(enq)
    matrix = ct.readiness_matrix(
        direction=direction, mode=mode, dangerous_goods=bool(enq.dangerous_goods)
    )
    job.doc_checklist = ct.checklist_from_matrix(matrix)
    db.commit()
    db.refresh(job)
    return {"job": cp.job_to_api(job, cp.get_partner_settings(db)), "readiness": matrix}


@router.get("/enquiries/{enquiry_id}/pack.pdf")
def compliance_pack_pdf(enquiry_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    enq = _owned_enquiry(db, enquiry_id)
    try:
        pdf = ct.compliance_pack_pdf_bytes(db, enq)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"PDF generation failed: {e}") from e
    filename = f"compliance-pack-{(enq.enquiry_id or enq.id)}.pdf".replace(" ", "_")
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
