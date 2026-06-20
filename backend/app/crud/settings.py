"""Brevo / UI singleton settings CRUD."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from app.business_code import merge_code_conventions, normalize_code_counters
from app.models import BrevoSettings, CrmBrandingSettings, UiSettings
from app.redis_cache import cache_delete, cache_get, cache_set
from app.services.app_shell_cache import invalidate_app_shell_cache
from app.schemas.settings import (
    BrevoSettingsWrite,
    CrmBrandingSettingsWrite,
    DocumentNumberingSettingsWrite,
    UiSettingsWrite,
)

_CACHE_BREVO = "crm:settings:brevo"
_CACHE_BRANDING = "crm:settings:branding"


def _brevo_to_dict(row: BrevoSettings | None) -> dict[str, Any]:
    if not row:
        return {}
    return {
        "senderEmail": row.sender_email,
        "senderName": row.sender_name,
        "replyToEmail": row.reply_to_email,
        "organizationName": row.organization_name,
        "apiKey": row.api_key,
    }


def get_brevo_settings(db: Session) -> dict[str, Any]:
    hit = cache_get(_CACHE_BREVO)
    if hit is not None:
        return hit
    row = db.get(BrevoSettings, 1)
    out = _brevo_to_dict(row)
    cache_set(_CACHE_BREVO, out)
    return out


def put_brevo_settings(db: Session, p: BrevoSettingsWrite) -> dict[str, Any]:
    row = db.get(BrevoSettings, 1)
    if not row:
        row = BrevoSettings(id=1)
        db.add(row)
    row.sender_email = p.sender_email
    row.sender_name = p.sender_name
    row.reply_to_email = p.reply_to_email
    row.organization_name = p.organization_name
    row.api_key = p.api_key
    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(row)
    cache_delete(_CACHE_BREVO)
    invalidate_app_shell_cache()
    return _brevo_to_dict(row)


def get_ui_settings(db: Session) -> dict[str, Any]:
    row = db.get(UiSettings, 1)
    if not row:
        return {"appTourEnabled": True}
    return {
        "sidebarCollapsed": row.sidebar_collapsed,
        "dashboardShowKpis": row.dashboard_show_kpis,
        "appTourEnabled": bool(row.app_tour_enabled),
    }


def _branding_to_dict(row: CrmBrandingSettings | None) -> dict[str, Any]:
    if not row:
        return {
            "applicationName": None,
            "applicationLogoUrl": None,
            "faviconUrl": None,
            "companyLogoUrl": None,
            "documentHeader": None,
        }
    return {
        "applicationName": row.application_name,
        "applicationLogoUrl": row.application_logo_url,
        "faviconUrl": row.favicon_url,
        "companyLogoUrl": row.company_logo_url,
        "documentHeader": row.document_header,
    }


def get_crm_branding_settings(db: Session) -> dict[str, Any]:
    hit = cache_get(_CACHE_BRANDING)
    if hit is not None:
        return hit
    row = db.get(CrmBrandingSettings, 1)
    if not row:
        row = CrmBrandingSettings(id=1)
        db.add(row)
        db.commit()
        db.refresh(row)
    out = _branding_to_dict(row)
    cache_set(_CACHE_BRANDING, out)
    return out


def put_crm_branding_settings(db: Session, p: CrmBrandingSettingsWrite) -> dict[str, Any]:
    row = db.get(CrmBrandingSettings, 1)
    if not row:
        row = CrmBrandingSettings(id=1)
        db.add(row)
    if p.application_name is not None:
        v = (p.application_name or "").strip()
        row.application_name = v or None
    if p.application_logo_url is not None:
        v = (p.application_logo_url or "").strip()
        row.application_logo_url = v or None
    if p.favicon_url is not None:
        v = (p.favicon_url or "").strip()
        row.favicon_url = v or None
    if p.company_logo_url is not None:
        v = (p.company_logo_url or "").strip()
        row.company_logo_url = v or None
    if p.document_header is not None:
        v = (p.document_header or "").strip()
        row.document_header = v or None
    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(row)
    cache_delete(_CACHE_BRANDING)
    invalidate_app_shell_cache()
    return _branding_to_dict(row)


def get_document_numbering_settings(db: Session) -> dict[str, Any]:
    row = db.get(UiSettings, 1)
    configured = bool(row and (row.code_conventions is not None or row.code_counters is not None))
    conv_raw = row.code_conventions if row else None
    counters_raw = row.code_counters if row else None
    return {
        "configured": configured,
        "codeConventions": merge_code_conventions(conv_raw),
        "codeCounters": normalize_code_counters(counters_raw),
    }


def put_document_numbering_settings(db: Session, p: DocumentNumberingSettingsWrite) -> dict[str, Any]:
    row = db.get(UiSettings, 1)
    if not row:
        row = UiSettings(id=1)
        db.add(row)
    if p.code_conventions is not None:
        row.code_conventions = merge_code_conventions(p.code_conventions)
    if p.code_counters is not None:
        row.code_counters = normalize_code_counters(p.code_counters)
    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(row)
    invalidate_app_shell_cache()
    return get_document_numbering_settings(db)


def put_ui_settings(db: Session, p: UiSettingsWrite) -> dict[str, Any]:
    row = db.get(UiSettings, 1)
    if not row:
        row = UiSettings(id=1)
        db.add(row)
    if p.sidebar_collapsed is not None:
        row.sidebar_collapsed = p.sidebar_collapsed
    if p.dashboard_show_kpis is not None:
        row.dashboard_show_kpis = p.dashboard_show_kpis
    if p.app_tour_enabled is not None:
        row.app_tour_enabled = bool(p.app_tour_enabled)
    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(row)
    invalidate_app_shell_cache()
    return {
        "sidebarCollapsed": row.sidebar_collapsed,
        "dashboardShowKpis": row.dashboard_show_kpis,
        "appTourEnabled": bool(row.app_tour_enabled),
    }
