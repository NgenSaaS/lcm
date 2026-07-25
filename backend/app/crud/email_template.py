"""Email template CRUD — reads from ``v_email_templates``, writes to ``email_templates``."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.default_email_templates import DEFAULT_EMAIL_TEMPLATES
from app.models import EmailTemplate
from app.redis_cache import cache_delete
from app.services.app_shell_cache import invalidate_app_shell_cache, cache_get, cache_set
from app.services.html_sanitize import sanitize_email_html
from app.schemas.email_template import BrandingWrite, EmailTemplateWrite
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id, tenant_cache_prefix

from app.crud.ids import new_id


def _tid() -> str:
    return get_current_tenant_id() or DEFAULT_TENANT_ID


def _list_key() -> str:
    return f"{tenant_cache_prefix()}email-templates:list"


def _owned_template(db: Session, template_id: str) -> EmailTemplate | None:
    row = db.get(EmailTemplate, template_id)
    if not row or row.tenant_id != _tid():
        return None
    return row


def list_templates_from_view(db: Session) -> list[dict[str, Any]]:
    key = _list_key()
    hit = cache_get(key)
    if hit is not None:
        return hit
    tid = _tid()
    out: list[dict[str, Any]] = []
    for r in db.execute(
        text(
            """
            SELECT v.id, v.data
            FROM v_email_templates v
            INNER JOIN email_templates t ON t.id = v.id
            WHERE t.tenant_id = :tid
            ORDER BY v.created_at
            """
        ),
        {"tid": tid},
    ).mappings():
        d = dict(r["data"] or {})
        d["id"] = r["id"]
        out.append(d)
    cache_set(key, out)
    return out


def get_template_data(db: Session, template_id: str) -> dict[str, Any] | None:
    if not _owned_template(db, template_id):
        return None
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
    row.body_html_template = sanitize_email_html(p.body_html_template)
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
    tid = _tid()
    template_id = (p.id or "").strip() or new_id()
    row = EmailTemplate(id=template_id, tenant_id=tid)
    _apply_template(row, p)
    db.add(row)
    db.commit()
    db.refresh(row)
    cache_delete(_list_key())
    invalidate_app_shell_cache()
    d = get_template_data(db, template_id)
    assert d is not None
    return d


def replace_template(db: Session, template_id: str, p: EmailTemplateWrite) -> dict[str, Any] | None:
    row = _owned_template(db, template_id)
    if not row:
        return None
    _apply_template(row, p)
    db.commit()
    db.refresh(row)
    cache_delete(_list_key())
    invalidate_app_shell_cache()
    return get_template_data(db, template_id)


def delete_template(db: Session, template_id: str) -> bool:
    row = _owned_template(db, template_id)
    if not row:
        return False
    db.delete(row)
    db.commit()
    cache_delete(_list_key())
    invalidate_app_shell_cache()
    return True


def ensure_default_email_templates(db: Session) -> int:
    """Insert built-in templates for categories that have none. Returns count created."""
    tid = _tid()
    existing_cats = {
        c
        for c in db.scalars(
            select(EmailTemplate.category_code)
            .where(EmailTemplate.tenant_id == tid)
            .distinct()
        ).all()
        if c
    }
    created = 0
    for spec in DEFAULT_EMAIL_TEMPLATES:
        cat = spec.get("category")
        if not cat or cat in existing_cats:
            continue
        branding_spec = spec.get("branding") or {}
        # Fixed demo IDs are unique only within the default tenant; others get fresh ids.
        raw_id = spec.get("id")
        template_id = raw_id if tid == DEFAULT_TENANT_ID else None
        payload = EmailTemplateWrite(
            id=template_id,
            name=spec.get("name") or "Untitled",
            category=cat,
            subject_template=spec.get("subjectTemplate"),
            body_html_template=spec.get("bodyHtmlTemplate"),
            is_default=bool(spec.get("isDefault")),
            branding=BrandingWrite.model_validate(branding_spec) if branding_spec else None,
        )
        create_template(db, payload)
        existing_cats.add(cat)
        created += 1
    return created
