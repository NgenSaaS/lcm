"""Brevo / UI singleton settings CRUD."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from app.models import BrevoSettings, CrmBrandingSettings, UiSettings
from app.redis_cache import cache_delete, cache_get, cache_set
from app.services.app_shell_cache import invalidate_app_shell_cache
from app.schemas.settings import BrevoSettingsWrite, CrmBrandingSettingsWrite, UiSettingsWrite

_CACHE_BREVO = "crm:settings:brevo"
_CACHE_BRANDING = "crm:settings:branding"


def _mask_api_key(api_key: str | None) -> dict[str, Any]:
    key = str(api_key or "").strip()
    if not key:
        return {"apiKey": "", "apiKeySet": False, "apiKeyHint": ""}
    hint = f"…{key[-4:]}" if len(key) >= 4 else "…set"
    return {"apiKey": "", "apiKeySet": True, "apiKeyHint": hint}


def _brevo_to_dict(row: BrevoSettings | None, *, include_secret: bool = False) -> dict[str, Any]:
    if not row:
        return {
            "senderEmail": None,
            "senderName": None,
            "replyToEmail": None,
            "organizationName": None,
            **_mask_api_key(None),
        }
    base = {
        "senderEmail": row.sender_email,
        "senderName": row.sender_name,
        "replyToEmail": row.reply_to_email,
        "organizationName": row.organization_name,
    }
    if include_secret:
        return {**base, "apiKey": row.api_key or "", "apiKeySet": bool((row.api_key or "").strip()), "apiKeyHint": ""}
    return {**base, **_mask_api_key(row.api_key)}


def get_brevo_settings(db: Session) -> dict[str, Any]:
    """Public settings view — API key is never returned in full."""
    hit = cache_get(_CACHE_BREVO)
    if hit is not None:
        # Re-mask in case older cache entries stored plaintext
        if hit.get("apiKey"):
            hit = {**hit, **_mask_api_key(hit.get("apiKey"))}
            hit["apiKey"] = ""
        return hit
    row = db.get(BrevoSettings, 1)
    out = _brevo_to_dict(row, include_secret=False)
    cache_set(_CACHE_BREVO, out)
    return out


def get_brevo_settings_raw(db: Session) -> dict[str, Any]:
    """Internal use only (server-side send). Includes plaintext apiKey from DB."""
    row = db.get(BrevoSettings, 1)
    return _brevo_to_dict(row, include_secret=True)


def put_brevo_settings(db: Session, p: BrevoSettingsWrite) -> dict[str, Any]:
    row = db.get(BrevoSettings, 1)
    if not row:
        row = BrevoSettings(id=1)
        db.add(row)
    row.sender_email = p.sender_email
    row.sender_name = p.sender_name
    row.reply_to_email = p.reply_to_email
    row.organization_name = p.organization_name
    # Empty / placeholder apiKey means "keep existing" so masked GETs do not wipe the key
    incoming = (p.api_key or "").strip() if p.api_key is not None else ""
    if incoming and incoming not in ("••••", "...", "unchanged"):
        row.api_key = incoming
    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(row)
    cache_delete(_CACHE_BREVO)
    invalidate_app_shell_cache()
    return _brevo_to_dict(row, include_secret=False)


def get_bulk_import_sync_limit(db: Session) -> int:
    row = db.get(UiSettings, 1)
    if not row or row.bulk_import_sync_limit is None:
        return 50
    return max(1, int(row.bulk_import_sync_limit))


def get_bulk_import_max_rows(db: Session) -> int:
    from app.config import get_settings

    row = db.get(UiSettings, 1)
    if row and getattr(row, "bulk_import_max_rows", None) is not None:
        return max(1, int(row.bulk_import_max_rows))
    return max(1, get_settings().bulk_import_max_rows_default)


def get_bulk_import_worker_batch_size(db: Session) -> int:
    from app.config import get_settings

    row = db.get(UiSettings, 1)
    if row and getattr(row, "bulk_import_worker_batch_size", None) is not None:
        return max(1, int(row.bulk_import_worker_batch_size))
    return max(1, get_settings().bulk_import_worker_batch_size_default)


def get_ui_settings(db: Session) -> dict[str, Any]:
    row = db.get(UiSettings, 1)
    if not row:
        return {
            "appTourEnabled": True,
            "quickEnquiryBotEnabled": True,
            "bulkImportSyncLimit": 50,
            "bulkImportMaxRows": 10000,
            "bulkImportWorkerBatchSize": 20,
        }
    return {
        "sidebarCollapsed": row.sidebar_collapsed,
        "dashboardShowKpis": row.dashboard_show_kpis,
        "appTourEnabled": bool(row.app_tour_enabled),
        "quickEnquiryBotEnabled": bool(getattr(row, "quick_enquiry_bot_enabled", True)),
        "bulkImportSyncLimit": get_bulk_import_sync_limit(db),
        "bulkImportMaxRows": get_bulk_import_max_rows(db),
        "bulkImportWorkerBatchSize": get_bulk_import_worker_batch_size(db),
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
    if p.quick_enquiry_bot_enabled is not None:
        row.quick_enquiry_bot_enabled = bool(p.quick_enquiry_bot_enabled)
    if p.bulk_import_sync_limit is not None:
        row.bulk_import_sync_limit = max(1, int(p.bulk_import_sync_limit))
    if p.bulk_import_max_rows is not None:
        row.bulk_import_max_rows = max(1, int(p.bulk_import_max_rows))
    if p.bulk_import_worker_batch_size is not None:
        row.bulk_import_worker_batch_size = max(1, int(p.bulk_import_worker_batch_size))
    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(row)
    invalidate_app_shell_cache()
    return {
        "sidebarCollapsed": row.sidebar_collapsed,
        "dashboardShowKpis": row.dashboard_show_kpis,
        "appTourEnabled": bool(row.app_tour_enabled),
        "quickEnquiryBotEnabled": bool(getattr(row, "quick_enquiry_bot_enabled", True)),
        "bulkImportSyncLimit": get_bulk_import_sync_limit(db),
        "bulkImportMaxRows": get_bulk_import_max_rows(db),
        "bulkImportWorkerBatchSize": get_bulk_import_worker_batch_size(db),
    }
