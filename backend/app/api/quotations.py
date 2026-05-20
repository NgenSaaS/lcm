from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.crud import quotation as quotation_crud
from app.database import get_db
from app.deps import StaffUser
from app.schemas.quotation import QuotationWrite

router = APIRouter()


@router.get("")
def list_quotations(
    _user: StaffUser,
    db: Session = Depends(get_db),
    limit: int = Query(200, ge=1, le=500),
    offset: int = Query(0, ge=0),
):
    return quotation_crud.list_quotations_page(db, limit=limit, offset=offset)


@router.get("/{quotation_id}")
def get_quotation(quotation_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    row = quotation_crud.get_quotation(db, quotation_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    return row


@router.post("", status_code=status.HTTP_201_CREATED)
def create_quotation(body: QuotationWrite, _user: StaffUser, db: Session = Depends(get_db)):
    try:
        return quotation_crud.create_quotation(db, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e


@router.put("/{quotation_id}")
def update_quotation(
    quotation_id: str, body: QuotationWrite, _user: StaffUser, db: Session = Depends(get_db)
):
    try:
        out = quotation_crud.replace_quotation(db, quotation_id, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e
    if not out:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    return out


@router.delete("/{quotation_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_quotation(quotation_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    if not quotation_crud.delete_quotation(db, quotation_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    return None
