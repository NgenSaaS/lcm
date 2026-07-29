"""Public self-serve signup + audit box request endpoints."""
from __future__ import annotations

import hashlib
import logging
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from pydantic.alias_generators import to_camel
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.config import get_settings
from app.crud.ids import new_id
from app.database import get_db
from app.models import Tenant
from app.models.self_serve import AuditRequest, PendingSignup
from app.security import limiter
from app.services.brevo_send import resolve_brevo_api_key, send_brevo_payload
from app.services.disposable_email import is_disposable_email
from app.services.tenant_provision import provision_tenant
from app.services.tenant_resolve import is_valid_tenant_slug

_log = logging.getLogger(__name__)
router = APIRouter()


def _hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _tenant_login_url(slug: str) -> str:
    settings = get_settings()
    domain = (settings.root_domain or "localhost").lstrip(".")
    scheme = "http" if "localhost" in domain else "https"
    return f"{scheme}://{slug}.{domain}/login"


def _require_signup_enabled() -> None:
    if not get_settings().self_serve_signup_enabled:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Self-serve signup is temporarily disabled. Join the waitlist or contact sales.",
        )


class SignupBody(BaseModel):
    company_name: str = Field(..., min_length=1, max_length=255, alias="companyName")
    slug: str = Field(..., min_length=1, max_length=63)
    email: EmailStr
    admin_name: str = Field(default="", max_length=255, alias="adminName")
    tos_accepted: bool = Field(default=False, alias="tosAccepted")

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class VerifyBody(BaseModel):
    token: str = Field(..., min_length=10)

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class AuditRequestBody(BaseModel):
    company_name: str = Field(..., min_length=1, max_length=255, alias="companyName")
    contact_name: str = Field(..., min_length=1, max_length=255, alias="contactName")
    contact_email: EmailStr = Field(..., alias="contactEmail")
    nda_accepted: bool = Field(default=False, alias="ndaAccepted")
    rfp_deadline: str | None = Field(default=None, max_length=64, alias="rfpDeadline")
    scope_note: str | None = Field(default=None, max_length=4000, alias="scopeNote")

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


@router.post("/signup")
@limiter.limit(lambda: get_settings().rate_limit_signup)
async def start_signup(request: Request, db: Session = Depends(get_db)):
    # Parse JSON from Request so SlowAPI does not demote the body param to query.
    _require_signup_enabled()
    body = SignupBody.model_validate(await request.json())
    if not body.tos_accepted:
        raise HTTPException(status_code=400, detail="You must accept the Terms of Service")
    email = str(body.email).strip().lower()
    if is_disposable_email(email):
        raise HTTPException(status_code=400, detail="Please use a work email address")
    slug = body.slug.strip().lower()
    if not is_valid_tenant_slug(slug):
        raise HTTPException(status_code=400, detail="Invalid workspace slug")
    if db.scalar(select(Tenant.id).where(Tenant.slug == slug)):
        raise HTTPException(status_code=409, detail="Workspace slug already taken")

    raw = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    row = PendingSignup(
        id=new_id(),
        email=email,
        company_name=body.company_name.strip(),
        slug=slug,
        admin_name=(body.admin_name or "").strip(),
        token_hash=_hash_token(raw),
        tos_accepted_at=now,
        expires_at=now + timedelta(hours=48),
    )
    db.add(row)
    db.commit()

    settings = get_settings()
    root = (settings.root_url or "").rstrip("/")
    if not root:
        domain = (settings.root_domain or "localhost").lstrip(".")
        scheme = "http" if "localhost" in domain else "https"
        root = f"{scheme}://{domain}"
    verify_url = f"{root}/verify-email?token={raw}"

    try:
        if resolve_brevo_api_key(db, settings):
            await send_brevo_payload(
                db,
                {
                    "to": [{"email": email}],
                    "subject": "Verify your Logistics CRM trial",
                    "htmlContent": (
                        f"<p>Confirm your workspace <strong>{slug}</strong>.</p>"
                        f'<p><a href="{verify_url}">Verify email &amp; open trial</a></p>'
                        f"<p>This link expires in 48 hours.</p>"
                    ),
                },
            )
        else:
            _log.warning("Brevo not configured — signup verify URL logged")
            _log.info("signup_verify_url slug=%s url=%s", slug, verify_url)
    except Exception as e:
        _log.warning("signup email send failed: %s", e)
        _log.info("signup_verify_url slug=%s url=%s", slug, verify_url)

    return {"ok": True, "message": "Check your email to verify and open your trial workspace."}


@router.post("/signup/verify")
@limiter.limit(lambda: get_settings().rate_limit_signup)
async def verify_signup(request: Request, db: Session = Depends(get_db)):
    _require_signup_enabled()
    body = VerifyBody.model_validate(await request.json())
    th = _hash_token(body.token.strip())
    row = db.scalar(select(PendingSignup).where(PendingSignup.token_hash == th))
    if not row or row.consumed_at is not None:
        raise HTTPException(status_code=400, detail="Invalid or already used verification link")
    now = datetime.now(timezone.utc)
    exp = row.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < now:
        raise HTTPException(status_code=400, detail="Verification link expired")

    # Relax RLS for cross-tenant provision from apex
    try:
        db.execute(text("SET LOCAL app.tenant_id = ''"))
    except Exception:
        pass

    try:
        tenant, admin, password = provision_tenant(
            db,
            slug=row.slug,
            name=row.company_name,
            admin_email=row.email,
            admin_name=row.admin_name or row.email,
            plan="starter",
            mode="sandbox",
            created_via="self_serve",
        )
    except ValueError as e:
        raise HTTPException(status_code=409, detail=str(e)) from e

    row.consumed_at = now
    db.commit()

    return {
        "ok": True,
        "loginUrl": _tenant_login_url(tenant.slug),
        "adminEmail": admin.email,
        "temporaryPassword": password,
        "slug": tenant.slug,
        "expiresAt": tenant.expires_at,
    }


@router.post("/audit-requests", status_code=status.HTTP_201_CREATED)
@limiter.limit(lambda: get_settings().rate_limit_audit_request)
async def create_audit_request(request: Request, db: Session = Depends(get_db)):
    _require_signup_enabled()
    body = AuditRequestBody.model_validate(await request.json())
    if not body.nda_accepted:
        raise HTTPException(status_code=400, detail="NDA acknowledgement is required")
    email = str(body.contact_email).strip().lower()
    if is_disposable_email(email):
        raise HTTPException(status_code=400, detail="Please use a work email address")

    row = AuditRequest(
        id=new_id(),
        company_name=body.company_name.strip(),
        contact_name=body.contact_name.strip(),
        contact_email=email,
        nda_accepted=True,
        rfp_deadline=(body.rfp_deadline or "").strip() or None,
        scope_note=(body.scope_note or "").strip() or None,
        status="pending",
    )
    db.add(row)
    db.commit()
    return {
        "ok": True,
        "id": row.id,
        "message": "Audit box request received. We will email you within one business day.",
    }
