"""Brevo / UI / branding settings CRUD — scoped per tenant."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from app.models import AppearanceSettings, BrevoSettings, CrmBrandingSettings, UiSettings
from app.redis_cache import cache_delete, cache_get, cache_set
from app.services.app_shell_cache import invalidate_app_shell_cache
from app.schemas.settings import (
    AppearanceSettingsWrite,
    BrevoSettingsWrite,
    CrmBrandingSettingsWrite,
    UiSettingsWrite,
)
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id, tenant_cache_prefix


def _tid(tenant_id: str | None = None) -> str:
    return tenant_id or get_current_tenant_id() or DEFAULT_TENANT_ID


def _cache_brevo(tenant_id: str) -> str:
    return f"{tenant_cache_prefix(tenant_id)}settings:brevo"


def _cache_branding(tenant_id: str) -> str:
    return f"{tenant_cache_prefix(tenant_id)}settings:branding"


def _mask_api_key(api_key: str | None) -> dict[str, Any]:
    from app.services.secrets_crypto import decrypt_secret

    try:
        key = str(decrypt_secret(api_key) or "").strip() if api_key else ""
    except Exception:
        key = ""
    if not key:
        # Still show as set if ciphertext present
        if api_key and str(api_key).strip():
            return {"apiKey": "", "apiKeySet": True, "apiKeyHint": "…set"}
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
        from app.services.secrets_crypto import decrypt_secret

        try:
            plain = decrypt_secret(row.api_key) or ""
        except Exception:
            plain = ""
        return {
            **base,
            "apiKey": plain,
            "apiKeySet": bool(plain.strip()),
            "apiKeyHint": "",
        }
    return {**base, **_mask_api_key(row.api_key)}


def get_brevo_settings(db: Session, tenant_id: str | None = None) -> dict[str, Any]:
    """Public settings view — API key is never returned in full."""
    tid = _tid(tenant_id)
    hit = cache_get(_cache_brevo(tid))
    if hit is not None:
        if hit.get("apiKey"):
            hit = {**hit, **_mask_api_key(hit.get("apiKey"))}
            hit["apiKey"] = ""
        return hit
    row = db.get(BrevoSettings, tid)
    out = _brevo_to_dict(row, include_secret=False)
    cache_set(_cache_brevo(tid), out)
    return out


def get_brevo_settings_raw(db: Session, tenant_id: str | None = None) -> dict[str, Any]:
    """Internal use only (server-side send). Includes plaintext apiKey from DB."""
    tid = _tid(tenant_id)
    row = db.get(BrevoSettings, tid)
    return _brevo_to_dict(row, include_secret=True)


def put_brevo_settings(db: Session, p: BrevoSettingsWrite, tenant_id: str | None = None) -> dict[str, Any]:
    tid = _tid(tenant_id)
    row = db.get(BrevoSettings, tid)
    if not row:
        row = BrevoSettings(tenant_id=tid)
        db.add(row)
    row.sender_email = p.sender_email
    row.sender_name = p.sender_name
    row.reply_to_email = p.reply_to_email
    row.organization_name = p.organization_name
    incoming = (p.api_key or "").strip() if p.api_key is not None else ""
    if incoming and incoming not in ("••••", "...", "unchanged"):
        from app.services.secrets_crypto import encrypt_secret

        row.api_key = encrypt_secret(incoming)
    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(row)
    cache_delete(_cache_brevo(tid))
    invalidate_app_shell_cache(tid)
    return _brevo_to_dict(row, include_secret=False)


def get_bulk_import_sync_limit(db: Session, tenant_id: str | None = None) -> int:
    row = db.get(UiSettings, _tid(tenant_id))
    if not row or row.bulk_import_sync_limit is None:
        return 50
    return max(1, int(row.bulk_import_sync_limit))


def get_bulk_import_max_rows(db: Session, tenant_id: str | None = None) -> int:
    from app.config import get_settings

    row = db.get(UiSettings, _tid(tenant_id))
    if row and getattr(row, "bulk_import_max_rows", None) is not None:
        return max(1, int(row.bulk_import_max_rows))
    return max(1, get_settings().bulk_import_max_rows_default)


def get_bulk_import_worker_batch_size(db: Session, tenant_id: str | None = None) -> int:
    from app.config import get_settings

    row = db.get(UiSettings, _tid(tenant_id))
    if row and getattr(row, "bulk_import_worker_batch_size", None) is not None:
        return max(1, int(row.bulk_import_worker_batch_size))
    return max(1, get_settings().bulk_import_worker_batch_size_default)


def get_ui_settings(db: Session, tenant_id: str | None = None) -> dict[str, Any]:
    tid = _tid(tenant_id)
    row = db.get(UiSettings, tid)
    if not row:
        return {
            "appTourEnabled": True,
            "quickEnquiryBotEnabled": True,
            "bulkImportSyncLimit": 50,
            "bulkImportMaxRows": 10000,
            "bulkImportWorkerBatchSize": 20,
            "strictComplianceValidation": False,
        }
    return {
        "sidebarCollapsed": row.sidebar_collapsed,
        "dashboardShowKpis": row.dashboard_show_kpis,
        "appTourEnabled": bool(row.app_tour_enabled),
        "quickEnquiryBotEnabled": bool(getattr(row, "quick_enquiry_bot_enabled", True)),
        "bulkImportSyncLimit": get_bulk_import_sync_limit(db, tid),
        "bulkImportMaxRows": get_bulk_import_max_rows(db, tid),
        "bulkImportWorkerBatchSize": get_bulk_import_worker_batch_size(db, tid),
        "strictComplianceValidation": bool(getattr(row, "strict_compliance_validation", False)),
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


def get_crm_branding_settings(db: Session, tenant_id: str | None = None) -> dict[str, Any]:
    tid = _tid(tenant_id)
    hit = cache_get(_cache_branding(tid))
    if hit is not None:
        return hit
    row = db.get(CrmBrandingSettings, tid)
    if not row:
        row = CrmBrandingSettings(tenant_id=tid)
        db.add(row)
        db.commit()
        db.refresh(row)
    out = _branding_to_dict(row)
    cache_set(_cache_branding(tid), out)
    return out


def put_crm_branding_settings(
    db: Session, p: CrmBrandingSettingsWrite, tenant_id: str | None = None
) -> dict[str, Any]:
    tid = _tid(tenant_id)
    row = db.get(CrmBrandingSettings, tid)
    if not row:
        row = CrmBrandingSettings(tenant_id=tid)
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
    cache_delete(_cache_branding(tid))
    invalidate_app_shell_cache(tid)
    return _branding_to_dict(row)


def put_ui_settings(db: Session, p: UiSettingsWrite, tenant_id: str | None = None) -> dict[str, Any]:
    tid = _tid(tenant_id)
    row = db.get(UiSettings, tid)
    if not row:
        row = UiSettings(tenant_id=tid)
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
    if p.strict_compliance_validation is not None:
        row.strict_compliance_validation = bool(p.strict_compliance_validation)
    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(row)
    invalidate_app_shell_cache(tid)
    return {
        "sidebarCollapsed": row.sidebar_collapsed,
        "dashboardShowKpis": row.dashboard_show_kpis,
        "appTourEnabled": bool(row.app_tour_enabled),
        "quickEnquiryBotEnabled": bool(getattr(row, "quick_enquiry_bot_enabled", True)),
        "bulkImportSyncLimit": get_bulk_import_sync_limit(db, tid),
        "bulkImportMaxRows": get_bulk_import_max_rows(db, tid),
        "bulkImportWorkerBatchSize": get_bulk_import_worker_batch_size(db, tid),
        "strictComplianceValidation": bool(getattr(row, "strict_compliance_validation", False)),
    }

def _cache_appearance(tenant_id: str) -> str:
    return f"{tenant_cache_prefix(tenant_id)}settings:appearance"


def _appearance_to_dict(row: AppearanceSettings | None) -> dict[str, Any]:
    if not row:
        return {
            "themeId": "freightDesk",
            "colorMode": "light",
            "fontPairId": None,
            "density": "comfortable",
            "animationSpeed": "normal",
            "primaryOverride": None,
        }
    return {
        "themeId": row.theme_id or "freightDesk",
        "colorMode": row.color_mode or "light",
        "fontPairId": row.font_pair_id,
        "density": row.density or "comfortable",
        "animationSpeed": row.animation_speed or "normal",
        "primaryOverride": row.primary_override,
    }


def get_appearance_settings(db: Session, tenant_id: str | None = None) -> dict[str, Any]:
    tid = _tid(tenant_id)
    hit = cache_get(_cache_appearance(tid))
    if hit is not None:
        return hit
    row = db.get(AppearanceSettings, tid)
    if not row:
        row = AppearanceSettings(tenant_id=tid)
        db.add(row)
        db.commit()
        db.refresh(row)
    out = _appearance_to_dict(row)
    cache_set(_cache_appearance(tid), out)
    return out


def put_appearance_settings(
    db: Session, p: AppearanceSettingsWrite, tenant_id: str | None = None
) -> dict[str, Any]:
    tid = _tid(tenant_id)
    row = db.get(AppearanceSettings, tid)
    if not row:
        row = AppearanceSettings(tenant_id=tid)
        db.add(row)
    if p.theme_id is not None:
        row.theme_id = (p.theme_id or "freightDesk").strip() or "freightDesk"
    if p.color_mode is not None:
        mode = (p.color_mode or "light").strip().lower()
        row.color_mode = mode if mode in ("light", "dark", "system") else "light"
    if p.font_pair_id is not None:
        row.font_pair_id = (p.font_pair_id or "").strip() or None
    if p.density is not None:
        row.density = (p.density or "comfortable").strip() or "comfortable"
    if p.animation_speed is not None:
        speed = (p.animation_speed or "normal").strip().lower()
        row.animation_speed = speed if speed in ("fast", "normal", "slow") else "normal"
    if p.primary_override is not None:
        v = (p.primary_override or "").strip()
        row.primary_override = v or None
    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(row)
    out = _appearance_to_dict(row)
    cache_set(_cache_appearance(tid), out)
    invalidate_app_shell_cache(tid)
    return out

