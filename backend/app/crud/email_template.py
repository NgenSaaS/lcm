"""Email template CRUD — reads from ``v_email_templates``, writes to ``email_templates``."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.models import EmailTemplate
from app.redis_cache import cache_delete
from app.services.app_shell_cache import invalidate_app_shell_cache, cache_get, cache_set
from app.schemas.email_template import EmailTemplateWrite

from app.crud.ids import new_id

_LIST_KEY = "crm:email-templates:list"


def list_templates_from_view(db: Session) -> list[dict[str, Any]]:
    hit = cache_get(_LIST_KEY)
    if hit is not None:
        return hit
    out: list[dict[str, Any]] = []
    for r in db.execute(
        text("SELECT id, data FROM v_email_templates ORDER BY created_at")
    ).mappings():
        d = dict(r["data"] or {})
        d["id"] = r["id"]
        out.append(d)
    cache_set(_LIST_KEY, out)
    return out


def get_template_data(db: Session, template_id: str) -> dict[str, Any] | None:
    row = db.execute(
        text("SELECT id, data FROM v_email_templates WHERE id = :id"),
        {"id": template_id},
    ).mappings().first()
    if not row:
        return None
    d = dict(row["data"] or {})
    d["id"] = row["id"]
    return d


def _apply_template(row: EmailTemplate, p: EmailTemplateWrite) -> None:
    row.name = p.name or ""
    row.category_code = p.category
    row.subject_template = p.subject_template
    row.body_html_template = p.body_html_template
    row.is_default = p.is_default
    b = p.branding
    if b:
        row.branding_company_name = b.company_name
        row.branding_accent_color = b.accent_color
        row.branding_logo_url = b.logo_url
        row.branding_logo_alt = b.logo_alt
        row.branding_logo_max_width_px = b.logo_max_width_px
        row.branding_header_tagline = b.header_tagline
        row.branding_footer_note = b.footer_note
    now = datetime.now(timezone.utc)
    row.updated_at = now
    if row.created_at is None:  # type: ignore[comparison-overlap]
        row.created_at = now


def create_template(db: Session, p: EmailTemplateWrite) -> dict[str, Any]:
    tid = (p.id or "").strip() or new_id()
    row = EmailTemplate(id=tid)
    _apply_template(row, p)
    db.add(row)
    db.commit()
    db.refresh(row)
    cache_delete(_LIST_KEY)
    invalidate_app_shell_cache()
    d = get_template_data(db, tid)
    assert d is not None
    return d


def replace_template(db: Session, template_id: str, p: EmailTemplateWrite) -> dict[str, Any] | None:
    row = db.get(EmailTemplate, template_id)
    if not row:
        return None
    _apply_template(row, p)
    db.commit()
    db.refresh(row)
    cache_delete(_LIST_KEY)
    invalidate_app_shell_cache()
    return get_template_data(db, template_id)


def delete_template(db: Session, template_id: str) -> bool:
    row = db.get(EmailTemplate, template_id)
    if not row:
        return False
    db.delete(row)
    db.commit()
    cache_delete(_LIST_KEY)
    invalidate_app_shell_cache()
    return True
