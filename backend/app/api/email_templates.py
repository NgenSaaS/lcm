from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.crud import email_template as tpl_crud
from app.database import get_db
from app.deps import StaffUser, require_module
from app.schemas.email_template import EmailTemplateWrite

router = APIRouter(dependencies=[Depends(require_module("email_templates"))])


@router.get("")
def list_templates(_user: StaffUser, db: Session = Depends(get_db)):
    return tpl_crud.list_templates_from_view(db)


@router.post("", status_code=status.HTTP_201_CREATED)
def create_template(body: EmailTemplateWrite, _user: StaffUser, db: Session = Depends(get_db)):
    try:
        return tpl_crud.create_template(db, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e


@router.put("/{template_id}")
def update_template(
    template_id: str, body: EmailTemplateWrite, _user: StaffUser, db: Session = Depends(get_db)
):
    try:
        out = tpl_crud.replace_template(db, template_id, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e
    if not out:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    return out


@router.delete("/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_template(template_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    if not tpl_crud.delete_template(db, template_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    return None
