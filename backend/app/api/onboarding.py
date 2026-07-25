"""Invite activation and onboarding checklist."""
from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from pydantic.alias_generators import to_camel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.crud.ids import new_id
from app.database import get_db
from app.deps import CurrentTenant, CurrentUser, SettingsEditUser, StaffUser
from app.models import Tenant, User
from app.models.billing import Invite, TenantOnboarding
from app.security import hash_password
from app.services.audit import audit_from_request
from app.services.entitlements import assert_seat_available
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

router = APIRouter()


def _hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


class InviteCreate(BaseModel):
    email: EmailStr
    role: str = "admin"
    name: str = ""

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class InviteCreated(BaseModel):
    id: str
    email: str
    activate_url: str | None = None
    token: str | None = None  # only returned once; prefer emailing link

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class ActivateBody(BaseModel):
    token: str
    password: str = Field(..., min_length=12, max_length=512)
    name: str = ""

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class OnboardingOut(BaseModel):
    branding_done: bool = False
    users_invited: bool = False
    brevo_sender_done: bool = False
    clients_imported: bool = False
    first_enquiry: bool = False
    first_quote: bool = False
    complete: bool = False

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class OnboardingPatch(BaseModel):
    branding_done: bool | None = None
    users_invited: bool | None = None
    brevo_sender_done: bool | None = None
    clients_imported: bool | None = None
    first_enquiry: bool | None = None
    first_quote: bool | None = None

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


def _ensure_onboarding(db: Session, tenant_id: str) -> TenantOnboarding:
    row = db.get(TenantOnboarding, tenant_id)
    if not row:
        row = TenantOnboarding(tenant_id=tenant_id)
        db.add(row)
        db.flush()
    return row


def _onboarding_out(row: TenantOnboarding) -> OnboardingOut:
    flags = [
        row.branding_done,
        row.users_invited,
        row.brevo_sender_done,
        row.clients_imported,
        row.first_enquiry,
        row.first_quote,
    ]
    return OnboardingOut(
        branding_done=row.branding_done,
        users_invited=row.users_invited,
        brevo_sender_done=row.brevo_sender_done,
        clients_imported=row.clients_imported,
        first_enquiry=row.first_enquiry,
        first_quote=row.first_quote,
        complete=all(flags),
    )


@router.post("/invites", response_model=InviteCreated, status_code=status.HTTP_201_CREATED)
def create_invite(
    body: InviteCreate,
    request: Request,
    user: SettingsEditUser,
    tenant: CurrentTenant,
    db: Session = Depends(get_db),
):
    assert_seat_available(db, tenant.id)
    email = str(body.email).strip().lower()
    raw = secrets.token_urlsafe(32)
    inv = Invite(
        id=new_id(),
        tenant_id=tenant.id,
        email=email,
        role=body.role or "admin",
        token_hash=_hash_token(raw),
        expires_at=datetime.now(timezone.utc) + timedelta(days=7),
        created_by_user_id=user.id,
    )
    db.add(inv)
    ob = _ensure_onboarding(db, tenant.id)
    ob.users_invited = True
    audit_from_request(
        db,
        request,
        action="invite.create",
        actor_user_id=user.id,
        tenant_id=tenant.id,
        resource_type="invite",
        resource_id=inv.id,
        metadata={"email": email},
    )
    db.commit()
    settings = get_settings()
    if settings.root_domain:
        activate_url = f"https://{tenant.slug}.{settings.root_domain}/activate?token={raw}"
    elif settings.root_url:
        activate_url = f"{settings.root_url.rstrip('/')}/activate?token={raw}"
    else:
        activate_url = f"/activate?token={raw}"
    return InviteCreated(id=inv.id, email=email, activate_url=activate_url, token=raw)


@router.post("/invites/activate")
def activate_invite(body: ActivateBody, request: Request, db: Session = Depends(get_db)):
    th = _hash_token(body.token.strip())
    inv = db.scalar(select(Invite).where(Invite.token_hash == th))
    if not inv or inv.accepted_at is not None:
        raise HTTPException(status_code=400, detail="Invalid or used invite")
    if inv.expires_at < datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="Invite expired")
    assert_seat_available(db, inv.tenant_id)
    existing = db.scalar(
        select(User).where(User.tenant_id == inv.tenant_id, User.email == inv.email)
    )
    if existing:
        raise HTTPException(status_code=409, detail="User already exists")
    from app.services.password_policy import validate_staff_password

    err = validate_staff_password(body.password)
    if err:
        raise HTTPException(status_code=400, detail=err)
    u = User(
        id=new_id(),
        tenant_id=inv.tenant_id,
        email=inv.email,
        name=(body.name or inv.email).strip(),
        role=inv.role,
        is_super_user=inv.role == "admin",
        hashed_password=hash_password(body.password),
        must_change_password=False,
        password_changed_at=datetime.now(timezone.utc),
    )
    db.add(u)
    inv.accepted_at = datetime.now(timezone.utc)
    audit_from_request(
        db,
        request,
        action="invite.accept",
        actor_user_id=u.id,
        tenant_id=inv.tenant_id,
        resource_type="user",
        resource_id=u.id,
    )
    db.commit()
    return {"id": u.id, "email": u.email, "tenantId": inv.tenant_id}


@router.get("/onboarding", response_model=OnboardingOut)
def get_onboarding(_user: StaffUser, db: Session = Depends(get_db)):
    tid = get_current_tenant_id() or DEFAULT_TENANT_ID
    return _onboarding_out(_ensure_onboarding(db, tid))


@router.patch("/onboarding", response_model=OnboardingOut)
def patch_onboarding(
    body: OnboardingPatch,
    user: SettingsEditUser,
    db: Session = Depends(get_db),
):
    tid = get_current_tenant_id() or DEFAULT_TENANT_ID
    row = _ensure_onboarding(db, tid)
    for field in (
        "branding_done",
        "users_invited",
        "brevo_sender_done",
        "clients_imported",
        "first_enquiry",
        "first_quote",
    ):
        val = getattr(body, field)
        if val is not None:
            setattr(row, field, bool(val))
    db.commit()
    db.refresh(row)
    return _onboarding_out(row)
