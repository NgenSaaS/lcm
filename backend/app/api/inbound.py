"""P3 email-to-enquiry: Brevo inbound → draft review queue."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.crud.ids import new_id
from app.database import get_db
from app.deps import StaffUser, SettingsEditUser
from app.models.privacy_growth import EnquiryDraft, InboundMessage
from app.services.audit import audit_from_request
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

router = APIRouter()


def _tid() -> str:
    return get_current_tenant_id() or DEFAULT_TENANT_ID


class DraftAccept(BaseModel):
    client_id: str = Field(..., min_length=1)
    notes: str | None = None

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


@router.post("/inbound/brevo", include_in_schema=False)
async def brevo_inbound(request: Request, db: Session = Depends(get_db)):
    body = await request.json()
    slug = str(body.get("tenantSlug") or body.get("tenant_slug") or "").strip().lower()
    tid = DEFAULT_TENANT_ID
    if slug:
        from app.models import Tenant

        t = db.scalar(select(Tenant).where(Tenant.slug == slug))
        if t:
            tid = t.id
    from_email = str(body.get("from") or body.get("From") or body.get("sender") or "")[:255]
    subject = str(body.get("subject") or body.get("Subject") or "")[:512]
    text = str(body.get("text") or body.get("body") or body.get("HtmlBody") or "")[:20000]
    msg = InboundMessage(
        id=new_id(),
        tenant_id=tid,
        message_id=str(body.get("messageId") or body.get("Message-Id") or "")[:255] or None,
        from_email=from_email or None,
        subject=subject or None,
        body_text=text or None,
        parse_status="parsed",
    )
    db.add(msg)
    draft = EnquiryDraft(
        id=new_id(),
        tenant_id=tid,
        source_message_id=msg.id,
        proposed_json={
            "fromEmail": from_email,
            "subject": subject,
            "notes": text[:2000],
            "source": "email_inbound",
        },
        status="pending",
    )
    db.add(draft)
    db.commit()
    return {"messageId": msg.id, "draftId": draft.id}


@router.get("/enquiry-drafts")
def list_drafts(_user: StaffUser, db: Session = Depends(get_db)):
    rows = db.scalars(
        select(EnquiryDraft)
        .where(EnquiryDraft.tenant_id == _tid(), EnquiryDraft.status == "pending")
        .order_by(EnquiryDraft.created_at.desc())
        .limit(100)
    ).all()
    return {
        "items": [
            {
                "id": r.id,
                "proposed": r.proposed_json,
                "sourceMessageId": r.source_message_id,
                "createdAt": r.created_at,
            }
            for r in rows
        ]
    }


@router.post("/enquiry-drafts/{draft_id}/accept")
def accept_draft(
    draft_id: str,
    body: DraftAccept,
    request: Request,
    user: SettingsEditUser,
    db: Session = Depends(get_db),
):
    draft = db.get(EnquiryDraft, draft_id)
    if not draft or draft.tenant_id != _tid() or draft.status != "pending":
        raise HTTPException(status_code=404, detail="Draft not found")
    proposed = draft.proposed_json or {}
    from app.crud import enquiry as enquiry_crud
    from app.schemas.enquiry import EnquiryWrite

    write = EnquiryWrite.model_validate(
        {
            "clientId": body.client_id,
            "enquiryRemarks": body.notes or proposed.get("notes") or proposed.get("subject"),
            "contactEmail": proposed.get("fromEmail"),
            "source": "email_inbound",
            "status": "new",
        }
    )
    out = enquiry_crud.create_enquiry(db, write)
    enquiry_id = out.get("id") if isinstance(out, dict) else getattr(out, "id", None)
    draft.status = "accepted"
    draft.reviewed_by_user_id = user.id
    draft.enquiry_id = str(enquiry_id) if enquiry_id else None
    audit_from_request(
        db,
        request,
        action="enquiry.draft_accepted",
        actor_user_id=user.id,
        resource_type="enquiry",
        resource_id=draft.enquiry_id,
    )
    db.commit()
    return {"draftId": draft.id, "enquiryId": draft.enquiry_id, "status": "accepted"}


@router.post("/enquiry-drafts/{draft_id}/reject")
def reject_draft(draft_id: str, user: SettingsEditUser, db: Session = Depends(get_db)):
    draft = db.get(EnquiryDraft, draft_id)
    if not draft or draft.tenant_id != _tid():
        raise HTTPException(status_code=404)
    draft.status = "rejected"
    draft.reviewed_by_user_id = user.id
    db.commit()
    return {"status": "rejected"}
