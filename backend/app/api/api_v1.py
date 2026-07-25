"""Stable external API /api/v1 — API-key auth thin wrappers."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Header, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Client, Enquiry, Quotation, Shipment
from app.models.api_product import ApiKey
from app.services.api_keys import authenticate_api_key
from app.services.entitlements import assert_feature
from app.tenant_context import set_tenant_context

router = APIRouter()


def require_api_key(
    db: Session = Depends(get_db),
    authorization: str | None = Header(default=None),
    x_api_key: str | None = Header(default=None, alias="X-API-Key"),
) -> ApiKey:
    raw = None
    if x_api_key:
        raw = x_api_key.strip()
    elif authorization and authorization.lower().startswith("bearer "):
        raw = authorization.split(" ", 1)[1].strip()
    if not raw:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="API key required")
    key = authenticate_api_key(db, raw)
    if not key:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid API key")
    assert_feature(db, "api_access", key.tenant_id)
    from app.tenant_context import apply_rls_session, set_tenant_context

    set_tenant_context(tenant_id=key.tenant_id, tenant_slug=None, platform=False)
    apply_rls_session(db, key.tenant_id)
    return key


def _scope_ok(key: ApiKey, need: str) -> None:
    scopes = key.scopes or []
    if "admin" in scopes or "*" in scopes or need in scopes or "read" in scopes and need.startswith("read"):
        return
    if need.startswith("write") and ("write" in scopes or need in scopes):
        return
    raise HTTPException(status_code=403, detail=f"scope_required:{need}")


@router.get("/clients")
def v1_list_clients(
    key: ApiKey = Depends(require_api_key),
    db: Session = Depends(get_db),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    _scope_ok(key, "read:clients")
    rows = db.scalars(
        select(Client)
        .where(Client.tenant_id == key.tenant_id)
        .order_by(Client.created_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    return {
        "items": [
            {"id": r.id, "name": r.client_name, "email": r.email, "createdAt": r.created_at}
            for r in rows
        ]
    }


@router.get("/enquiries")
def v1_list_enquiries(
    key: ApiKey = Depends(require_api_key),
    db: Session = Depends(get_db),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    _scope_ok(key, "read:enquiries")
    rows = db.scalars(
        select(Enquiry)
        .where(Enquiry.tenant_id == key.tenant_id)
        .order_by(Enquiry.created_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    return {
        "items": [
            {
                "id": r.id,
                "clientId": r.client_id,
                "status": getattr(r, "status", None),
                "createdAt": r.created_at,
            }
            for r in rows
        ]
    }


@router.get("/quotations")
def v1_list_quotations(
    key: ApiKey = Depends(require_api_key),
    db: Session = Depends(get_db),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    _scope_ok(key, "read:quotations")
    rows = db.scalars(
        select(Quotation)
        .where(Quotation.tenant_id == key.tenant_id)
        .order_by(Quotation.created_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    return {
        "items": [
            {
                "id": r.id,
                "clientId": getattr(r, "client_id", None),
                "status": getattr(r, "status", None),
                "createdAt": r.created_at,
            }
            for r in rows
        ]
    }


@router.get("/shipments")
def v1_list_shipments(
    key: ApiKey = Depends(require_api_key),
    db: Session = Depends(get_db),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    _scope_ok(key, "read:shipments")
    rows = db.scalars(
        select(Shipment)
        .where(Shipment.tenant_id == key.tenant_id)
        .order_by(Shipment.created_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    return {
        "items": [
            {
                "id": r.id,
                "trackingPublicId": r.tracking_public_id,
                "statusCode": r.status_code,
                "locationLabel": r.location_label,
                "lastStatusAt": r.last_status_at,
            }
            for r in rows
        ]
    }
