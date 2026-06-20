from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.crud import settings as settings_crud
from app.database import get_db
from app.deps import CurrentUser, SettingsUser, StaffUser
from app.schemas.settings import BrevoSettingsWrite, CrmBrandingSettingsWrite, DocumentNumberingSettingsWrite, UiSettingsWrite

router = APIRouter()


@router.get("/brevo")
def get_brevo_settings(_user: StaffUser, db: Session = Depends(get_db)):
    return settings_crud.get_brevo_settings(db)


@router.put("/brevo")
def put_brevo_settings(body: BrevoSettingsWrite, _user: SettingsUser, db: Session = Depends(get_db)):
    try:
        return settings_crud.put_brevo_settings(db, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e


@router.get("/branding")
def get_crm_branding(_user: CurrentUser, db: Session = Depends(get_db)):
    return settings_crud.get_crm_branding_settings(db)


@router.put("/branding")
def put_crm_branding(
    body: CrmBrandingSettingsWrite, _user: SettingsUser, db: Session = Depends(get_db)
):
    try:
        return settings_crud.put_crm_branding_settings(db, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e


@router.get("/ui")
def get_ui_settings(_user: StaffUser, db: Session = Depends(get_db)):
    return settings_crud.get_ui_settings(db)


@router.put("/ui")
def put_ui_settings(body: UiSettingsWrite, _user: SettingsUser, db: Session = Depends(get_db)):
    try:
        return settings_crud.put_ui_settings(db, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e


@router.get("/document-numbering")
def get_document_numbering(_user: StaffUser, db: Session = Depends(get_db)):
    return settings_crud.get_document_numbering_settings(db)


@router.put("/document-numbering")
def put_document_numbering(
    body: DocumentNumberingSettingsWrite,
    _user: SettingsUser,
    db: Session = Depends(get_db),
):
    try:
        return settings_crud.put_document_numbering_settings(db, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e
