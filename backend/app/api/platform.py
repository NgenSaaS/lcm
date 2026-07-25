"""Platform control-plane API — tenant lifecycle for LCM operators.

All routes require a :class:`PlatformAdmin` (``is_platform_admin`` user with NULL
``tenant_id``). The :class:`TenantMiddleware` puts ``/api/platform`` requests in
platform mode; tenant-scoped writes below temporarily drop RLS scoping to the
unrestricted (``''``) setting so provisioning can read defaults and insert rows
for the freshly created tenant.
"""
from __future__ import annotations

import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from pydantic.alias_generators import to_camel
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.crud.ids import new_id
from app.database import get_db
from app.deps import PlatformAdmin
from app.models import Tenant, User
from app.security import hash_password
from app.services.tenant_provision import provision_tenant

router = APIRouter()


def _unrestrict_rls(db: Session) -> None:
    """Drop RLS scoping for a trusted platform write (reads defaults, writes any tenant)."""
    try:
        db.execute(text("SET LOCAL app.tenant_id = ''"))
    except Exception:
        # Non-Postgres backends / RLS not enabled — nothing to relax.
        pass


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------


class TenantOut(BaseModel):
    id: str
    slug: str
    name: str
    status: str
    plan: str | None = None
    trial_ends_at: datetime | None = None
    created_at: datetime | None = None
    user_count: int | None = None

    model_config = ConfigDict(from_attributes=True, populate_by_name=True, alias_generator=to_camel)


class TenantCreate(BaseModel):
    slug: str = Field(..., min_length=1, max_length=63)
    name: str = Field(..., min_length=1)
    admin_email: EmailStr
    admin_name: str = Field(default="", max_length=255)
    admin_password: str | None = Field(default=None, max_length=512)
    plan: str | None = Field(default=None, max_length=64)

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class TenantUpdate(BaseModel):
    status: str | None = Field(default=None)
    name: str | None = Field(default=None, min_length=1)
    plan: str | None = None

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class TenantAdminCreate(BaseModel):
    email: EmailStr
    name: str = Field(default="", max_length=255)
    password: str | None = Field(default=None, max_length=512)

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class ProvisionResult(BaseModel):
    tenant: TenantOut
    admin_email: str
    admin_password: str

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class AdminResult(BaseModel):
    id: str
    email: str
    name: str
    password: str

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


_ALLOWED_STATUS = frozenset({"active", "suspended", "provisioning"})


def _tenant_out(db: Session, row: Tenant, *, with_count: bool = False) -> TenantOut:
    count = None
    if with_count:
        count = int(
            db.scalar(select(func.count()).select_from(User).where(User.tenant_id == row.id)) or 0
        )
    return TenantOut(
        id=row.id,
        slug=row.slug,
        name=row.name,
        status=row.status,
        plan=row.plan,
        trial_ends_at=row.trial_ends_at,
        created_at=row.created_at,
        user_count=count,
    )


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------


@router.post("/tenants", response_model=ProvisionResult, status_code=status.HTTP_201_CREATED)
def create_tenant(body: TenantCreate, _admin: PlatformAdmin, db: Session = Depends(get_db)):
    _unrestrict_rls(db)
    try:
        tenant, admin, password = provision_tenant(
            db,
            slug=body.slug,
            name=body.name,
            admin_email=str(body.admin_email),
            admin_name=body.admin_name,
            admin_password=body.admin_password,
            plan=body.plan,
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(e)) from e
    return ProvisionResult(
        tenant=_tenant_out(db, tenant),
        admin_email=admin.email,
        admin_password=password,
    )


@router.get("/tenants", response_model=list[TenantOut])
def list_tenants(_admin: PlatformAdmin, db: Session = Depends(get_db)):
    rows = db.scalars(select(Tenant).order_by(Tenant.created_at.desc())).all()
    return [_tenant_out(db, r, with_count=True) for r in rows]


@router.get("/tenants/{tenant_id}", response_model=TenantOut)
def get_tenant(tenant_id: str, _admin: PlatformAdmin, db: Session = Depends(get_db)):
    row = db.get(Tenant, tenant_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant not found")
    return _tenant_out(db, row, with_count=True)


@router.patch("/tenants/{tenant_id}", response_model=TenantOut)
def update_tenant(
    tenant_id: str, body: TenantUpdate, _admin: PlatformAdmin, db: Session = Depends(get_db)
):
    row = db.get(Tenant, tenant_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant not found")
    if body.status is not None:
        if body.status not in _ALLOWED_STATUS:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"status must be one of {sorted(_ALLOWED_STATUS)}",
            )
        row.status = body.status
    if body.name is not None:
        row.name = body.name.strip()
    if body.plan is not None:
        row.plan = body.plan or None
    db.commit()
    db.refresh(row)
    # Tenant metadata (status/slug) is cached in tenant_resolve — drop it.
    try:
        from app.redis_cache import cache_delete

        cache_delete(f"crm:tenant:slug:{row.slug}")
    except Exception:
        pass
    return _tenant_out(db, row, with_count=True)


@router.post(
    "/tenants/{tenant_id}/admins",
    response_model=AdminResult,
    status_code=status.HTTP_201_CREATED,
)
def create_tenant_admin(
    tenant_id: str, body: TenantAdminCreate, _admin: PlatformAdmin, db: Session = Depends(get_db)
):
    tenant = db.get(Tenant, tenant_id)
    if not tenant:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant not found")
    _unrestrict_rls(db)
    email = str(body.email).strip().lower()
    exists = db.scalar(
        select(User.id).where(User.tenant_id == tenant_id, User.email == email)
    )
    if exists:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A user with that email already exists in this tenant",
        )
    password = body.password or secrets.token_urlsafe(16)
    admin = User(
        id=new_id(),
        tenant_id=tenant_id,
        email=email,
        name=(body.name or email).strip(),
        role="admin",
        is_super_user=True,
        is_platform_admin=False,
        hashed_password=hash_password(password),
        must_change_password=True,
        created_at=datetime.now(timezone.utc),
    )
    db.add(admin)
    db.commit()
    db.refresh(admin)
    return AdminResult(id=admin.id, email=admin.email, name=admin.name, password=password)
