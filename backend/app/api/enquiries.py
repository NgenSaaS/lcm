"""Enquiry API — normalized storage with read-side ``v_enquiries`` JSON shape."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.list_params import list_pagination_params, run_list_page
from app.crud import enquiry as enquiry_crud
from app.database import get_db
from app.deps import StaffUser, require_module
from app.schemas.enquiry import EnquiryWrite
from app.services.audit import record_audit
from app.services.entitlements import assert_tenant_writable

router = APIRouter(dependencies=[Depends(require_module("enquiries"))])


@router.get("")
def list_enquiries(
    _user: StaffUser,
    db: Session = Depends(get_db),
    pagination: tuple[int, int, str | None] = Depends(list_pagination_params),
    client_id: str | None = Query(None, alias="clientId"),
):
    limit, offset, cursor = pagination
    return run_list_page(
        lambda: enquiry_crud.list_enquiries_page(
            db, limit=limit, offset=offset, cursor=cursor, client_id=client_id
        )
    )


@router.get("/{enquiry_id}")
def get_enquiry(enquiry_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    row = enquiry_crud.get_enquiry(db, enquiry_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    return row


@router.post("", status_code=status.HTTP_201_CREATED)
def create_enquiry(body: EnquiryWrite, _user: StaffUser, db: Session = Depends(get_db)):
    assert_tenant_writable(db)
    try:
        out = enquiry_crud.create_enquiry(db, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e
    from app.services.onboarding_flags import mark_onboarding

    mark_onboarding(db, first_enquiry=True)
    db.commit()
    record_audit(
        db,
        action="enquiry.create",
        actor_user_id=_user.id,
        resource_type="enquiry",
        resource_id=str(out.get("id") or ""),
        commit=True,
    )
    return out


@router.put("/{enquiry_id}")
def update_enquiry(
    enquiry_id: str, body: EnquiryWrite, _user: StaffUser, db: Session = Depends(get_db)
):
    assert_tenant_writable(db)
    try:
        out = enquiry_crud.replace_enquiry(db, enquiry_id, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e
    if not out:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    record_audit(
        db,
        action="enquiry.update",
        actor_user_id=_user.id,
        resource_type="enquiry",
        resource_id=enquiry_id,
        commit=True,
    )
    return out


@router.delete("/{enquiry_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_enquiry(enquiry_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    assert_tenant_writable(db)
    if not enquiry_crud.delete_enquiry(db, enquiry_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    record_audit(
        db,
        action="enquiry.delete",
        actor_user_id=_user.id,
        resource_type="enquiry",
        resource_id=enquiry_id,
        commit=True,
    )
    return None
