"""Enquiry API — normalized storage with read-side ``v_enquiries`` JSON shape."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.crud import enquiry as enquiry_crud
from app.database import get_db
from app.deps import StaffUser
from app.schemas.enquiry import EnquiryWrite

router = APIRouter()


@router.get("")
def list_enquiries(
    _user: StaffUser,
    db: Session = Depends(get_db),
    limit: int = Query(200, ge=1, le=500),
    offset: int = Query(0, ge=0),
):
    return enquiry_crud.list_enquiries_page(db, limit=limit, offset=offset)


@router.get("/{enquiry_id}")
def get_enquiry(enquiry_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    row = enquiry_crud.get_enquiry(db, enquiry_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    return row


@router.post("", status_code=status.HTTP_201_CREATED)
def create_enquiry(body: EnquiryWrite, _user: StaffUser, db: Session = Depends(get_db)):
    try:
        return enquiry_crud.create_enquiry(db, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e


@router.put("/{enquiry_id}")
def update_enquiry(
    enquiry_id: str, body: EnquiryWrite, _user: StaffUser, db: Session = Depends(get_db)
):
    try:
        out = enquiry_crud.replace_enquiry(db, enquiry_id, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e
    if not out:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    return out


@router.delete("/{enquiry_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_enquiry(enquiry_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    if not enquiry_crud.delete_enquiry(db, enquiry_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    return None
