"""Lightweight app bootstrap — settings and counts without loading full CRM lists."""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.users import _user_out
from app.crud import client as client_crud
from app.crud import enquiry as enquiry_crud
from app.crud import invoice as invoice_crud
from app.crud import quotation as quotation_crud
from app.crud import email_template as email_crud
from app.crud import settings as settings_crud
from app.crud.pagination import DEFAULT_LIST_LIMIT
from app.database import get_db
from app.deps import StaffUser
from app.models import User

router = APIRouter()


@router.get("/shell")
def get_app_shell(_user: StaffUser, db: Session = Depends(get_db)):
    staff_users = db.scalars(
        select(User).where(User.role != "client_portal").order_by(User.email)
    ).all()
    return {
        "users": [_user_out(r) for r in staff_users],
        "brevoSettings": settings_crud.get_brevo_settings(db),
        "uiSettings": settings_crud.get_ui_settings(db),
        "appBranding": settings_crud.get_crm_branding_settings(db),
        "emailTemplates": email_crud.list_templates_from_view(db),
        "counts": {
            "clients": client_crud.count_clients(db),
            "enquiries": enquiry_crud.count_enquiries(db),
            "quotations": quotation_crud.count_quotations(db),
            "invoices": invoice_crud.count_invoices(db),
        },
        "listPageSize": DEFAULT_LIST_LIMIT,
    }
