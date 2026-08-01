"""Provision a new SaaS tenant (settings, templates, first admin)."""
from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import (
    BrevoSettings,
    CrmBrandingSettings,
    DemoSeedMarker,
    EmailTemplate,
    Tenant,
    UiSettings,
    User,
)
from app.security import hash_password
from app.services.tenant_resolve import is_valid_tenant_slug
from app.tenant_context import DEFAULT_TENANT_ID

_ALLOWED_MODES = frozenset({"sandbox", "audit", "production"})
_ALLOWED_CREATED_VIA = frozenset({"self_serve", "platform", "convert"})


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"


def ensure_default_tenant(db: Session) -> Tenant:
    row = db.get(Tenant, DEFAULT_TENANT_ID)
    if row:
        return row
    from app.config import get_settings

    slug = (get_settings().default_tenant_slug or "default").strip().lower()
    row = Tenant(
        id=DEFAULT_TENANT_ID,
        slug=slug,
        name="Platform Management",
        status="active",
        created_at=datetime.now(timezone.utc),
    )
    db.add(row)
    db.flush()
    ensure_tenant_settings(db, row.id, name=row.name)
    from app.services.billing_seed import ensure_tenant_billing

    ensure_tenant_billing(db, row.id, plan_code="growth", status="active")
    from app.services.tenant_modules import ensure_tenant_modules

    ensure_tenant_modules(db, row.id)
    db.commit()
    db.refresh(row)
    return row


def ensure_tenant_settings(db: Session, tenant_id: str, *, name: str | None = None) -> None:
    from app.services.demo_branding import demo_branding_for_slug

    if not db.get(BrevoSettings, tenant_id):
        db.add(
            BrevoSettings(
                tenant_id=tenant_id,
                organization_name=name,
                sender_name=name,
            )
        )
    if not db.get(UiSettings, tenant_id):
        db.add(UiSettings(tenant_id=tenant_id))
    branding = db.get(CrmBrandingSettings, tenant_id)
    tenant = db.get(Tenant, tenant_id)
    slug = (tenant.slug if tenant else None) or "default"
    brand = demo_branding_for_slug(slug, fallback_name=name)
    if not branding:
        db.add(
            CrmBrandingSettings(
                tenant_id=tenant_id,
                application_name=brand["applicationName"],
                document_header=brand["documentHeader"],
                company_logo_url=brand["companyLogoUrl"],
            )
        )
    if not db.get(DemoSeedMarker, tenant_id):
        db.add(DemoSeedMarker(tenant_id=tenant_id))
    db.flush()


def clone_default_email_templates(db: Session, tenant_id: str) -> int:
    """Copy email templates from the default tenant into ``tenant_id``."""
    if tenant_id == DEFAULT_TENANT_ID:
        return 0
    existing = db.scalar(
        select(EmailTemplate.id).where(EmailTemplate.tenant_id == tenant_id).limit(1)
    )
    if existing:
        return 0
    sources = db.scalars(
        select(EmailTemplate).where(EmailTemplate.tenant_id == DEFAULT_TENANT_ID)
    ).all()
    n = 0
    for src in sources:
        db.add(
            EmailTemplate(
                id=_new_id("et"),
                tenant_id=tenant_id,
                name=src.name,
                category_code=src.category_code,
                subject_template=src.subject_template,
                body_html_template=src.body_html_template,
                is_default=src.is_default,
                branding_company_name=src.branding_company_name,
                branding_accent_color=src.branding_accent_color,
                branding_logo_url=src.branding_logo_url,
                branding_logo_alt=src.branding_logo_alt,
                branding_logo_max_width_px=src.branding_logo_max_width_px,
                branding_header_tagline=src.branding_header_tagline,
                branding_footer_note=src.branding_footer_note,
            )
        )
        n += 1
    db.flush()
    return n


def provision_tenant(
    db: Session,
    *,
    slug: str,
    name: str,
    admin_email: str,
    admin_name: str = "",
    admin_password: str | None = None,
    plan: str | None = None,
    mode: str = "production",
    created_via: str = "platform",
    expires_at: datetime | None = None,
    trial_days: int | None = None,
) -> tuple[Tenant, User, str]:
    """
    Create tenant + settings + first admin.
    Returns (tenant, admin_user, plaintext_password).
    """
    slug_n = (slug or "").strip().lower()
    if not is_valid_tenant_slug(slug_n):
        raise ValueError("Invalid tenant slug")
    if db.scalar(select(Tenant.id).where(Tenant.slug == slug_n)):
        raise ValueError("Tenant slug already exists")

    mode_n = (mode or "production").strip().lower()
    if mode_n not in _ALLOWED_MODES:
        raise ValueError("Invalid tenant mode")
    via_n = (created_via or "platform").strip().lower()
    if via_n not in _ALLOWED_CREATED_VIA:
        raise ValueError("Invalid created_via")

    settings = get_settings()
    now = datetime.now(timezone.utc)
    ttl = expires_at
    if ttl is None and mode_n in ("sandbox", "audit"):
        days = trial_days
        if days is None:
            days = (
                settings.sandbox_default_days
                if mode_n == "sandbox"
                else settings.audit_default_days
            )
        ttl = now + timedelta(days=max(1, int(days)))

    billing_status = "trialing" if mode_n in ("sandbox", "audit") or ttl else "trialing"
    if mode_n == "production" and ttl is None:
        billing_status = "active"

    plan_code = plan or ("starter" if mode_n == "sandbox" else "growth")

    tenant_id = _new_id("t")
    tenant = Tenant(
        id=tenant_id,
        slug=slug_n,
        name=(name or slug_n).strip(),
        status="provisioning",
        plan=plan_code,
        mode=mode_n,
        created_via=via_n,
        expires_at=ttl,
        trial_ends_at=ttl,
        created_at=now,
    )
    db.add(tenant)
    db.flush()

    ensure_tenant_settings(db, tenant_id, name=tenant.name)
    clone_default_email_templates(db, tenant_id)

    password = admin_password or secrets.token_urlsafe(16)
    admin = User(
        id=_new_id("u"),
        tenant_id=tenant_id,
        email=admin_email.strip().lower(),
        name=(admin_name or admin_email).strip(),
        role="admin",
        is_super_user=True,
        is_platform_admin=False,
        hashed_password=hash_password(password),
        must_change_password=True,
    )
    db.add(admin)
    from app.services.billing_seed import ensure_tenant_billing

    ensure_tenant_billing(
        db,
        tenant_id,
        plan_code=plan_code,
        status=billing_status,
        trial_ends_at=ttl if billing_status == "trialing" else None,
    )
    from app.services.tenant_modules import ensure_tenant_modules

    ensure_tenant_modules(db, tenant_id)
    tenant.status = "active"
    db.commit()
    db.refresh(tenant)
    db.refresh(admin)
    return tenant, admin, password
