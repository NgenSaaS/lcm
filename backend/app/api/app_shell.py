"""Lightweight app bootstrap — settings and counts without loading full CRM lists."""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.users import _user_out_dict
from app.crud import client as client_crud
from app.crud import enquiry as enquiry_crud
from app.crud import invoice as invoice_crud
from app.crud import quotation as quotation_crud
from app.crud import shipment as shipment_crud
from app.crud.list_query import cached_count, tenant_list_keys
from app.crud import email_template as email_crud
from app.crud import settings as settings_crud
from app.crud.pagination import DEFAULT_LIST_LIMIT
from app.database import get_db
from app.deps import StaffUser
from app.models import User
from app.services.app_shell_cache import get_cached_shell, invalidate_app_shell_cache, set_cached_shell
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

router = APIRouter()


def _tid() -> str:
    return get_current_tenant_id() or DEFAULT_TENANT_ID


def _build_app_shell(db: Session) -> dict:
    tid = _tid()
    staff_users = db.scalars(
        select(User)
        .where(User.role != "client_portal", User.tenant_id == tid)
        .order_by(User.email)
    ).all()
    return {
        "users": [_user_out_dict(r) for r in staff_users],
        "brevoSettings": settings_crud.get_brevo_settings(db),
        "uiSettings": settings_crud.get_ui_settings(db),
        "appBranding": settings_crud.get_crm_branding_settings(db),
        "appearance": settings_crud.get_appearance_settings(db),
        "emailTemplates": email_crud.list_templates_from_view(db),
        "counts": {
            "clients": cached_count(db, tenant_list_keys("clients")[0], client_crud.count_clients),
            "enquiries": cached_count(
                db, tenant_list_keys("enquiries")[0], enquiry_crud.count_enquiries
            ),
            "quotations": cached_count(
                db, tenant_list_keys("quotations")[0], quotation_crud.count_quotations
            ),
            "invoices": cached_count(
                db, tenant_list_keys("invoices")[0], invoice_crud.count_invoices
            ),
            "shipments": cached_count(
                db, tenant_list_keys("shipments")[0], shipment_crud.count_shipments
            ),
        },
        "listPageSize": DEFAULT_LIST_LIMIT,
    }


@router.get("/shell")
def get_app_shell(_user: StaffUser, db: Session = Depends(get_db)):
    created = email_crud.ensure_default_email_templates(db)
    if created:
        invalidate_app_shell_cache()
    cached = get_cached_shell()
    if cached is not None and not created:
        return cached
    payload = _build_app_shell(db)
    set_cached_shell(payload)
    return payload
