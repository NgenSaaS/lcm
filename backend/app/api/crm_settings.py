from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.crud import settings as settings_crud
from app.database import get_db
from app.deps import CurrentUser, SettingsEditUser, StaffUser
from app.schemas.settings import (
    AppearanceSettingsWrite,
    BrevoSettingsWrite,
    CrmBrandingSettingsWrite,
    UiSettingsWrite,
)
from app.services.audit import audit_from_request
from app.services.entitlements import assert_feature, assert_subscription_active
from app.services.onboarding_flags import mark_onboarding

router = APIRouter()


@router.get("/brevo")
def get_brevo_settings(_user: StaffUser, db: Session = Depends(get_db)):
    return settings_crud.get_brevo_settings(db)


@router.put("/brevo")
def put_brevo_settings(
    body: BrevoSettingsWrite,
    request: Request,
    _user: SettingsEditUser,
    db: Session = Depends(get_db),
):
    assert_subscription_active(db)
    try:
        out = settings_crud.put_brevo_settings(db, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e
    mark_onboarding(db, brevo_sender_done=True)
    audit_from_request(
        db,
        request,
        action="settings.brevo.update",
        actor_user_id=_user.id,
        resource_type="settings",
        resource_id="brevo",
        commit=True,
    )
    return out


@router.get("/branding")
def get_crm_branding(_user: CurrentUser, db: Session = Depends(get_db)):
    return settings_crud.get_crm_branding_settings(db)


@router.put("/branding")
def put_crm_branding(
    body: CrmBrandingSettingsWrite,
    request: Request,
    _user: SettingsEditUser,
    db: Session = Depends(get_db),
):
    assert_subscription_active(db)
    assert_feature(db, "branding")
    try:
        out = settings_crud.put_crm_branding_settings(db, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e
    mark_onboarding(db, branding_done=True)
    audit_from_request(
        db,
        request,
        action="settings.branding.update",
        actor_user_id=_user.id,
        resource_type="settings",
        resource_id="branding",
        commit=True,
    )
    return out


@router.get("/ui")
def get_ui_settings(_user: StaffUser, db: Session = Depends(get_db)):
    return settings_crud.get_ui_settings(db)


@router.put("/ui")
def put_ui_settings(
    body: UiSettingsWrite,
    request: Request,
    _user: SettingsEditUser,
    db: Session = Depends(get_db),
):
    assert_subscription_active(db)
    try:
        out = settings_crud.put_ui_settings(db, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e
    audit_from_request(
        db,
        request,
        action="settings.ui.update",
        actor_user_id=_user.id,
        resource_type="settings",
        resource_id="ui",
        commit=True,
    )
    return out


@router.get("/appearance")
def get_appearance_settings(_user: StaffUser, db: Session = Depends(get_db)):
    return settings_crud.get_appearance_settings(db)


@router.put("/appearance")
def put_appearance_settings(
    body: AppearanceSettingsWrite,
    request: Request,
    _user: SettingsEditUser,
    db: Session = Depends(get_db),
):
    assert_subscription_active(db)
    try:
        out = settings_crud.put_appearance_settings(db, body)
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e
    audit_from_request(
        db,
        request,
        action="settings.appearance.update",
        actor_user_id=_user.id,
        resource_type="settings",
        resource_id="appearance",
        commit=True,
    )
    return out
