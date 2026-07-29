from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.list_params import list_pagination_params, run_list_page
from app.crud import quotation as quotation_crud
from app.database import get_db
from app.deps import StaffUser, require_module
from app.schemas.quotation import QuotationWrite
from app.services.audit import record_audit
from app.services.entitlements import assert_tenant_writable

router = APIRouter(dependencies=[Depends(require_module("quotations"))])


@router.get("")
def list_quotations(
    _user: StaffUser,
    db: Session = Depends(get_db),
    pagination: tuple[int, int, str | None] = Depends(list_pagination_params),
    client_id: str | None = Query(None, alias="clientId"),
):
    limit, offset, cursor = pagination
    return run_list_page(
        lambda: quotation_crud.list_quotations_page(
            db, limit=limit, offset=offset, cursor=cursor, client_id=client_id
        )
    )


@router.get("/{quotation_id}")
def get_quotation(quotation_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    row = quotation_crud.get_quotation(db, quotation_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    return row


@router.post("", status_code=status.HTTP_201_CREATED)
def create_quotation(body: QuotationWrite, _user: StaffUser, db: Session = Depends(get_db)):
    assert_tenant_writable(db)
    try:
        out = quotation_crud.create_quotation(db, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e
    from app.services.onboarding_flags import mark_onboarding

    mark_onboarding(db, first_quote=True)
    db.commit()
    record_audit(
        db,
        action="quotation.create",
        actor_user_id=_user.id,
        resource_type="quotation",
        resource_id=str(out.get("id") or ""),
        commit=True,
    )
    return out


@router.put("/{quotation_id}")
def update_quotation(
    quotation_id: str, body: QuotationWrite, _user: StaffUser, db: Session = Depends(get_db)
):
    assert_tenant_writable(db)
    try:
        out = quotation_crud.replace_quotation(db, quotation_id, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e
    if not out:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    record_audit(
        db,
        action="quotation.update",
        actor_user_id=_user.id,
        resource_type="quotation",
        resource_id=quotation_id,
        commit=True,
    )
    return out


@router.delete("/{quotation_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_quotation(quotation_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    assert_tenant_writable(db)
    if not quotation_crud.delete_quotation(db, quotation_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    record_audit(
        db,
        action="quotation.delete",
        actor_user_id=_user.id,
        resource_type="quotation",
        resource_id=quotation_id,
        commit=True,
    )
    return None
