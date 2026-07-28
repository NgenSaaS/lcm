"""Customs jobs API + partner inbound webhooks (partner-led ICEGATE/CHA)."""
from __future__ import annotations

import json
import logging

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel
from sqlalchemy.orm import Session

from app.api.list_params import list_pagination_params
from app.database import get_db
from app.deps import StaffUser, require_module
from app.models.customs_job import CUSTOMS_JOB_STATUSES
from app.services import customs_partner as cp
from app.tenant_context import apply_rls_session, set_tenant_context

_log = logging.getLogger(__name__)

router = APIRouter(
    prefix="/integrations/customs",
    tags=["customs"],
    dependencies=[Depends(require_module("customs_partner"))],
)
webhook_router = APIRouter(prefix="/integrations/customs", tags=["customs"])


class JobCreate(BaseModel):
    direction: str = "import"
    enquiry_id: str | None = Field(default=None, alias="enquiryId")
    shipment_id: str | None = Field(default=None, alias="shipmentId")
    client_id: str | None = Field(default=None, alias="clientId")
    cha_name: str | None = Field(default=None, alias="chaName")
    iec_code: str | None = Field(default=None, alias="iecCode")
    notes: str | None = None

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class JobPatch(BaseModel):
    status: str | None = None
    cha_name: str | None = Field(default=None, alias="chaName")
    iec_code: str | None = Field(default=None, alias="iecCode")
    bill_of_entry_no: str | None = Field(default=None, alias="billOfEntryNo")
    shipping_bill_no: str | None = Field(default=None, alias="shippingBillNo")
    icegate_ref: str | None = Field(default=None, alias="icegateRef")
    partner_job_id: str | None = Field(default=None, alias="partnerJobId")
    notes: str | None = None
    doc_checklist: list | None = Field(default=None, alias="docChecklist")

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class PartnerSettingsWrite(BaseModel):
    provider: str | None = None
    enabled: bool | None = None
    handoff_url: str | None = Field(default=None, alias="handoffUrl")
    portal_url_template: str | None = Field(default=None, alias="portalUrlTemplate")
    webhook_secret: str | None = Field(default=None, alias="webhookSecret")

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


@router.get("/jobs")
def list_jobs(
    _user: StaffUser,
    db: Session = Depends(get_db),
    pagination: tuple[int, int, str | None] = Depends(list_pagination_params),
):
    limit, offset, _cursor = pagination
    return cp.list_jobs_page(db, limit=limit, offset=offset)


@router.post("/jobs", status_code=status.HTTP_201_CREATED)
def create_job(body: JobCreate, user: StaffUser, db: Session = Depends(get_db)):
    try:
        job = cp.create_job(
            db,
            direction=body.direction,
            enquiry_id=body.enquiry_id,
            shipment_id=body.shipment_id,
            client_id=body.client_id,
            cha_name=body.cha_name,
            iec_code=body.iec_code,
            notes=body.notes,
            actor_user_id=user.id,
        )
        db.commit()
        db.refresh(job)
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    settings = cp.get_partner_settings(db)
    return cp.job_to_api(job, settings)


@router.get("/jobs/{job_id}")
def get_job(job_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    job = cp.get_owned_job(db, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Customs job not found")
    return cp.job_to_api(job, cp.get_partner_settings(db))


@router.patch("/jobs/{job_id}")
def patch_job(job_id: str, body: JobPatch, _user: StaffUser, db: Session = Depends(get_db)):
    job = cp.get_owned_job(db, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Customs job not found")
    data = body.model_dump(exclude_unset=True)
    if "status" in data and data["status"] is not None:
        st = str(data["status"]).lower()
        if st not in CUSTOMS_JOB_STATUSES:
            raise HTTPException(status_code=400, detail=f"Invalid status: {st}")
        job.status = st
        cp.append_status_history(job, st, note="updated by staff")
    for attr, key in (
        ("cha_name", "cha_name"),
        ("iec_code", "iec_code"),
        ("bill_of_entry_no", "bill_of_entry_no"),
        ("shipping_bill_no", "shipping_bill_no"),
        ("icegate_ref", "icegate_ref"),
        ("partner_job_id", "partner_job_id"),
        ("notes", "notes"),
        ("doc_checklist", "doc_checklist"),
    ):
        if key in data:
            setattr(job, attr, data[key])
    db.commit()
    db.refresh(job)
    return cp.job_to_api(job, cp.get_partner_settings(db))


@router.post("/jobs/{job_id}/handoff")
def handoff_job(job_id: str, user: StaffUser, db: Session = Depends(get_db)):
    job = cp.get_owned_job(db, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Customs job not found")
    try:
        result = cp.handoff_job(db, job, actor_user_id=user.id)
        db.commit()
        db.refresh(job)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    return {"job": cp.job_to_api(job, cp.get_partner_settings(db)), "handoff": result}


@router.get("/settings")
def get_settings(_user: StaffUser, db: Session = Depends(get_db)):
    return cp.settings_to_api(cp.get_partner_settings(db))


@router.put("/settings")
def put_settings(body: PartnerSettingsWrite, _user: StaffUser, db: Session = Depends(get_db)):
    try:
        row = cp.update_partner_settings(
            db,
            provider=body.provider,
            enabled=body.enabled,
            handoff_url=body.handoff_url,
            portal_url_template=body.portal_url_template,
            webhook_secret=body.webhook_secret,
        )
        db.commit()
        db.refresh(row)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    return cp.settings_to_api(row)


@webhook_router.post("/webhooks/{provider}")
async def customs_partner_webhook(provider: str, request: Request, db: Session = Depends(get_db)):
    """Inbound status from CHA / customs SaaS partner (CSRF-exempt)."""
    if provider not in ("manual", "generic_webhook"):
        raise HTTPException(status_code=404, detail="Unknown provider")

    body = await request.body()
    try:
        event = json.loads(body.decode("utf-8") or "{}")
    except json.JSONDecodeError as e:
        raise HTTPException(status_code=400, detail="Invalid JSON") from e

    job_id = str(event.get("jobId") or event.get("job_id") or "").strip()
    tenant_id = str(event.get("tenantId") or event.get("tenant_id") or "").strip()
    if not job_id:
        raise HTTPException(status_code=400, detail="jobId required")

    # Prefer payload tenant; fall back to Host-resolved job lookup after RLS unset
    from app.models.customs_job import CustomsJob

    job = db.get(CustomsJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Customs job not found")
    if tenant_id and job.tenant_id != tenant_id:
        raise HTTPException(status_code=404, detail="Customs job not found")

    set_tenant_context(tenant_id=job.tenant_id)
    apply_rls_session(db, job.tenant_id)
    settings = cp.get_partner_settings(db, job.tenant_id)

    from app.config import get_settings

    app_settings = get_settings()
    is_prod = (app_settings.environment or "").lower() == "production"
    secret_set = bool(settings.webhook_secret_encrypted)
    if secret_set or is_prod:
        sig = request.headers.get("X-LCM-Signature") or request.headers.get("X-Customs-Signature")
        if not cp.verify_partner_signature(settings, body, sig):
            raise HTTPException(status_code=400, detail="Invalid signature")

    status_val = str(event.get("status") or "").strip()
    if not status_val:
        raise HTTPException(status_code=400, detail="status required")

    try:
        updated = cp.apply_partner_status(
            db,
            job_id=job.id,
            status=status_val,
            partner_job_id=event.get("partnerJobId") or event.get("partner_job_id"),
            bill_of_entry_no=event.get("billOfEntryNo") or event.get("bill_of_entry_no"),
            shipping_bill_no=event.get("shippingBillNo") or event.get("shipping_bill_no"),
            icegate_ref=event.get("icegateRef") or event.get("icegate_ref"),
            note=event.get("note"),
        )
        db.commit()
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e

    _log.info("customs partner webhook ok job=%s status=%s", updated.id, updated.status)
    return {"ok": True, "jobId": updated.id, "status": updated.status}
