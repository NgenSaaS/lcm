"""Platform control-plane API — tenant lifecycle for LCM operators.

All routes require a :class:`PlatformAdmin`. Platform operators belong to the
reserved first workspace, while legacy tenant-less operators remain supported.
The :class:`TenantMiddleware` puts ``/api/platform`` requests in
platform mode; tenant-scoped writes below temporarily drop RLS scoping to the
unrestricted (``''``) setting so provisioning can read defaults and insert rows
for the freshly created tenant.
"""
from __future__ import annotations

import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from pydantic.alias_generators import to_camel
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.api.list_params import list_pagination_params
from app.crud.ids import new_id
from app.database import get_db
from app.deps import PlatformAdmin
from app.models import (
    BulkImportJob,
    Client,
    Enquiry,
    Invoice,
    Quotation,
    Shipment,
    Tenant,
    User,
)
from app.security import hash_password
from app.services.audit import audit_from_request
from app.services.platform_admin import is_primary_platform_admin, primary_platform_admin_id
from app.services.tenant_modules import (
    catalog_payload,
    get_modules_map,
    set_modules,
)
from app.services.tenant_provision import provision_tenant
from app.tenant_context import DEFAULT_TENANT_ID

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
    client_count: int | None = None
    enquiry_count: int | None = None
    quotation_count: int | None = None
    invoice_count: int | None = None
    shipment_count: int | None = None
    open_import_jobs: int | None = None
    last_user_activity_at: datetime | None = None
    subscription_status: str | None = None
    is_management: bool = False
    modules: dict[str, bool] | None = None

    model_config = ConfigDict(from_attributes=True, populate_by_name=True, alias_generator=to_camel)


class TenantCreate(BaseModel):
    slug: str = Field(..., min_length=1, max_length=63)
    name: str = Field(..., min_length=1)
    admin_email: EmailStr
    admin_name: str = Field(default="", max_length=255)
    admin_password: str | None = Field(default=None, max_length=512)
    plan: str | None = Field(default=None, max_length=64)
    modules: dict[str, bool] | None = None

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class TenantUpdate(BaseModel):
    status: str | None = Field(default=None)
    name: str | None = Field(default=None, min_length=1)
    plan: str | None = None
    modules: dict[str, bool] | None = None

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


class TenantAdminOut(BaseModel):
    id: str
    email: str
    name: str
    is_super_user: bool = False
    is_platform_admin: bool = False
    created_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True, populate_by_name=True, alias_generator=to_camel)


class PlatformAccessBody(BaseModel):
    is_platform_admin: bool = Field(..., alias="isPlatformAdmin")

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


_ALLOWED_STATUS = frozenset({"active", "suspended", "provisioning"})


def _tenant_out(db: Session, row: Tenant, *, with_count: bool = False) -> TenantOut:
    user_count = client_count = enquiry_count = quotation_count = None
    invoice_count = shipment_count = open_jobs = None
    last_activity = None
    sub_status = None
    if with_count:
        tid = row.id
        user_count = int(
            db.scalar(select(func.count()).select_from(User).where(User.tenant_id == tid)) or 0
        )
        client_count = int(
            db.scalar(select(func.count()).select_from(Client).where(Client.tenant_id == tid)) or 0
        )
        enquiry_count = int(
            db.scalar(select(func.count()).select_from(Enquiry).where(Enquiry.tenant_id == tid)) or 0
        )
        quotation_count = int(
            db.scalar(select(func.count()).select_from(Quotation).where(Quotation.tenant_id == tid))
            or 0
        )
        invoice_count = int(
            db.scalar(select(func.count()).select_from(Invoice).where(Invoice.tenant_id == tid)) or 0
        )
        shipment_count = int(
            db.scalar(select(func.count()).select_from(Shipment).where(Shipment.tenant_id == tid))
            or 0
        )
        open_jobs = int(
            db.scalar(
                select(func.count())
                .select_from(BulkImportJob)
                .where(
                    BulkImportJob.tenant_id == tid,
                    BulkImportJob.status.in_(("queued", "running")),
                )
            )
            or 0
        )
        last_activity = db.scalar(
            select(func.max(User.created_at)).where(User.tenant_id == tid)
        )
        try:
            from app.models.billing import TenantSubscription

            sub = db.scalar(
                select(TenantSubscription).where(TenantSubscription.tenant_id == tid)
            )
            if sub:
                sub_status = sub.status
                if sub.updated_at and (last_activity is None or sub.updated_at > last_activity):
                    last_activity = sub.updated_at
        except Exception:
            pass
    modules = get_modules_map(db, row.id)
    return TenantOut(
        id=row.id,
        slug=row.slug,
        name=row.name,
        status=row.status,
        plan=row.plan,
        trial_ends_at=row.trial_ends_at,
        created_at=row.created_at,
        user_count=user_count,
        client_count=client_count,
        enquiry_count=enquiry_count,
        quotation_count=quotation_count,
        invoice_count=invoice_count,
        shipment_count=shipment_count,
        open_import_jobs=open_jobs,
        last_user_activity_at=last_activity,
        subscription_status=sub_status,
        is_management=row.id == DEFAULT_TENANT_ID,
        modules=modules,
    )


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------


@router.get("/modules")
def list_module_catalog(_admin: PlatformAdmin):
    """Code-defined module catalog + dependency edges for the platform UI."""
    return catalog_payload()


@router.post("/tenants", response_model=ProvisionResult, status_code=status.HTTP_201_CREATED)
def create_tenant(
    body: TenantCreate,
    request: Request,
    _admin: PlatformAdmin,
    db: Session = Depends(get_db),
):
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
    if body.modules is not None:
        result = set_modules(db, tenant.id, body.modules, actor_id=_admin.id)
        audit_from_request(
            db,
            request,
            action="tenant.modules.updated",
            actor_user_id=_admin.id,
            tenant_id=tenant.id,
            resource_type="tenant",
            resource_id=tenant.id,
            metadata={"before": result.before, "after": result.after, "changed": result.changed},
        )
        db.commit()
    audit_from_request(
        db,
        None,
        action="platform.tenant.create",
        actor_user_id=_admin.id,
        tenant_id=tenant.id,
        resource_type="tenant",
        resource_id=tenant.id,
        metadata={"slug": tenant.slug},
        commit=True,
    )
    return ProvisionResult(
        tenant=_tenant_out(db, tenant, with_count=True),
        admin_email=admin.email,
        admin_password=password,
    )


@router.get("/tenants")
def list_tenants(
    _admin: PlatformAdmin,
    db: Session = Depends(get_db),
    pagination: tuple[int, int, str | None] = Depends(list_pagination_params),
):
    _unrestrict_rls(db)
    limit, offset, _cursor = pagination
    total = db.scalar(select(func.count()).select_from(Tenant)) or 0
    rows = db.scalars(
        select(Tenant).order_by(Tenant.created_at.desc()).offset(offset).limit(limit)
    ).all()
    items = [_tenant_out(db, r, with_count=True) for r in rows]
    return {
        "items": items,
        "total": int(total),
        "limit": limit,
        "offset": offset,
        "hasMore": offset + len(items) < int(total),
        "nextCursor": None,
    }


@router.get("/tenants/{tenant_id}", response_model=TenantOut)
def get_tenant(tenant_id: str, _admin: PlatformAdmin, db: Session = Depends(get_db)):
    _unrestrict_rls(db)
    row = db.get(Tenant, tenant_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant not found")
    return _tenant_out(db, row, with_count=True)


@router.patch("/tenants/{tenant_id}", response_model=TenantOut)
def update_tenant(
    tenant_id: str,
    body: TenantUpdate,
    request: Request,
    _admin: PlatformAdmin,
    db: Session = Depends(get_db),
):
    _unrestrict_rls(db)
    row = db.get(Tenant, tenant_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant not found")
    if body.status is not None:
        if body.status not in _ALLOWED_STATUS:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"status must be one of {sorted(_ALLOWED_STATUS)}",
            )
        if row.id == DEFAULT_TENANT_ID and body.status != "active":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="The platform-management tenant cannot be suspended",
            )
        row.status = body.status
    if body.name is not None:
        row.name = body.name.strip()
    if body.plan is not None:
        row.plan = body.plan or None
    module_meta = None
    if body.modules is not None:
        result = set_modules(db, row.id, body.modules, actor_id=_admin.id)
        module_meta = {"before": result.before, "after": result.after, "changed": result.changed}
        audit_from_request(
            db,
            request,
            action="tenant.modules.updated",
            actor_user_id=_admin.id,
            tenant_id=row.id,
            resource_type="tenant",
            resource_id=row.id,
            metadata=module_meta,
        )
    audit_from_request(
        db,
        request,
        action="platform.tenant.update",
        actor_user_id=_admin.id,
        tenant_id=row.id,
        resource_type="tenant",
        resource_id=row.id,
        metadata={"status": row.status, "plan": row.plan, "modulesChanged": bool(module_meta)},
    )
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
    _unrestrict_rls(db)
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
    audit_from_request(
        db,
        None,
        action="platform.tenant.admin_created",
        actor_user_id=_admin.id,
        tenant_id=tenant_id,
        resource_type="user",
        resource_id=admin.id,
        metadata={"email": admin.email},
        commit=True,
    )
    return AdminResult(id=admin.id, email=admin.email, name=admin.name, password=password)


@router.get("/tenants/{tenant_id}/admins", response_model=list[TenantAdminOut])
def list_tenant_admins(
    tenant_id: str, _admin: PlatformAdmin, db: Session = Depends(get_db)
):
    _unrestrict_rls(db)
    if not db.get(Tenant, tenant_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant not found")
    rows = db.scalars(
        select(User)
        .where(User.tenant_id == tenant_id, User.role == "admin")
        .order_by(User.created_at)
    ).all()
    return [TenantAdminOut.model_validate(row) for row in rows]


@router.patch("/tenants/{tenant_id}/admins/{user_id}/platform-access", response_model=TenantAdminOut)
def set_platform_access(
    tenant_id: str,
    user_id: str,
    body: PlatformAccessBody,
    request: Request,
    admin: PlatformAdmin,
    db: Session = Depends(get_db),
):
    """Grant or revoke platform-admin on a tenant admin.

    Only the primary platform administrator (first-tenant master) may do this.
    """
    if not is_primary_platform_admin(admin):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the primary platform administrator can grant or revoke platform admin",
        )
    _unrestrict_rls(db)
    if tenant_id != DEFAULT_TENANT_ID:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Platform admin can only be granted to administrators of the management tenant",
        )
    row = db.scalar(
        select(User).where(
            User.id == user_id,
            User.tenant_id == tenant_id,
            User.role == "admin",
        )
    )
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Admin user not found")
    if row.id == primary_platform_admin_id() and not body.is_platform_admin:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The primary platform administrator cannot be demoted",
        )
    row.is_platform_admin = bool(body.is_platform_admin)
    if row.is_platform_admin:
        row.is_super_user = True
    audit_from_request(
        db,
        request,
        action="platform.operator.access_changed",
        actor_user_id=admin.id,
        tenant_id=tenant_id,
        resource_type="user",
        resource_id=row.id,
        metadata={"isPlatformAdmin": row.is_platform_admin},
    )
    db.commit()
    db.refresh(row)
    try:
        from app.services.user_auth_cache import invalidate_user_auth_cache

        invalidate_user_auth_cache(row.id)
    except Exception:
        pass
    return TenantAdminOut.model_validate(row)


@router.post("/tenants/{tenant_id}/export")
def request_tenant_export(
    tenant_id: str, request: Request, _admin: PlatformAdmin, db: Session = Depends(get_db)
):
    """Trigger tenant data export (privacy export job)."""
    _unrestrict_rls(db)
    row = db.get(Tenant, tenant_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant not found")
    from app.services.privacy_jobs import request_export, run_export_job

    job = request_export(db, tenant_id, _admin.id)
    audit_from_request(
        db,
        request,
        action="platform.tenant.export_requested",
        actor_user_id=_admin.id,
        tenant_id=tenant_id,
        resource_type="tenant",
        resource_id=tenant_id,
        metadata={"jobId": job.id},
    )
    db.commit()
    run_export_job(db, job.id)
    return {"jobId": job.id, "status": "completed"}


@router.get("/analytics/funnel")
def platform_funnel(
    _admin: PlatformAdmin, db: Session = Depends(get_db), tenant_id: str | None = None
):
    from app.models.privacy_growth import AnalyticsEvent

    _unrestrict_rls(db)
    q = select(AnalyticsEvent.event, func.count()).group_by(AnalyticsEvent.event)
    if tenant_id:
        q = q.where(AnalyticsEvent.tenant_id == tenant_id)
    rows = db.execute(q).all()
    return {"events": {str(e): int(c) for e, c in rows}}
