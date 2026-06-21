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
from app.crud.list_query import cached_count
from app.crud import email_template as email_crud
from app.crud import settings as settings_crud
from app.crud.pagination import DEFAULT_LIST_LIMIT
from app.database import get_db
from app.deps import StaffUser
from app.models import User
from app.services.app_shell_cache import get_cached_shell, invalidate_app_shell_cache, set_cached_shell

router = APIRouter()


def _build_app_shell(db: Session) -> dict:
    staff_users = db.scalars(
        select(User).where(User.role != "client_portal").order_by(User.email)
    ).all()
    return {
        "users": [_user_out_dict(r) for r in staff_users],
        "brevoSettings": settings_crud.get_brevo_settings(db),
        "uiSettings": settings_crud.get_ui_settings(db),
        "appBranding": settings_crud.get_crm_branding_settings(db),
        "emailTemplates": email_crud.list_templates_from_view(db),
        "counts": {
            "clients": cached_count(db, "crm:clients:count", client_crud.count_clients),
            "enquiries": cached_count(db, "crm:enquiries:count", enquiry_crud.count_enquiries),
            "quotations": cached_count(db, "crm:quotations:count", quotation_crud.count_quotations),
            "invoices": cached_count(db, "crm:invoices:count", invoice_crud.count_invoices),
            "shipments": cached_count(db, "crm:shipments:count", shipment_crud.count_shipments),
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
