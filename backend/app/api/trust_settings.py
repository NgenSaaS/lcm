"""API keys, webhooks, SSO settings, privacy, custom domain."""
from __future__ import annotations

import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.crud.ids import new_id
from app.database import get_db
from app.deps import SettingsEditUser, SettingsUser
from app.models.api_product import ApiKey, Webhook
from app.models.identity import TenantIdentityProvider
from app.models.privacy_growth import PrivacyJob
from app.models.tenant import Tenant
from app.services.api_keys import create_api_key
from app.services.audit import audit_from_request
from app.services.entitlements import assert_feature
from app.services.privacy_jobs import request_delete, request_export, run_export_job
from app.services.secrets_crypto import encrypt_secret
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

router = APIRouter()


def _tid() -> str:
    return get_current_tenant_id() or DEFAULT_TENANT_ID


class ApiKeyCreate(BaseModel):
    name: str = "API key"
    scopes: list[str] = Field(default_factory=lambda: ["read"])

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class WebhookCreate(BaseModel):
    url: str
    events: list[str] = Field(default_factory=lambda: ["*"])

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class SsoWrite(BaseModel):
    issuer: str
    client_id: str
    client_secret: str | None = None
    scopes: str = "openid email profile"
    enabled: bool = False

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class DomainWrite(BaseModel):
    custom_domain: str

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


@router.get("/api-keys")
def list_api_keys(_user: SettingsUser, db: Session = Depends(get_db)):
    assert_feature(db, "api_access")
    rows = db.scalars(select(ApiKey).where(ApiKey.tenant_id == _tid(), ApiKey.revoked_at.is_(None))).all()
    return {
        "items": [
            {
                "id": r.id,
                "name": r.name,
                "keyPrefix": r.key_prefix,
                "scopes": r.scopes,
                "expiresAt": r.expires_at,
                "lastUsedAt": r.last_used_at,
                "createdAt": r.created_at,
            }
            for r in rows
        ]
    }


@router.post("/api-keys", status_code=status.HTTP_201_CREATED)
def create_key(body: ApiKeyCreate, user: SettingsEditUser, db: Session = Depends(get_db)):
    assert_feature(db, "api_access")
    row, raw = create_api_key(
        db, tenant_id=_tid(), name=body.name, scopes=body.scopes, created_by=user.id
    )
    db.commit()
    return {"id": row.id, "name": row.name, "apiKey": raw, "keyPrefix": row.key_prefix}


@router.delete("/api-keys/{key_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_key(key_id: str, _user: SettingsEditUser, db: Session = Depends(get_db)):
    assert_feature(db, "api_access")
    row = db.get(ApiKey, key_id)
    if not row or row.tenant_id != _tid():
        raise HTTPException(status_code=404)
    row.revoked_at = datetime.now(timezone.utc)
    db.commit()
    return None


@router.get("/webhooks")
def list_webhooks(_user: SettingsUser, db: Session = Depends(get_db)):
    assert_feature(db, "api_access")
    rows = db.scalars(select(Webhook).where(Webhook.tenant_id == _tid())).all()
    return {
        "items": [
            {"id": r.id, "url": r.url, "events": r.events, "enabled": r.enabled, "createdAt": r.created_at}
            for r in rows
        ]
    }


@router.post("/webhooks", status_code=status.HTTP_201_CREATED)
def create_webhook(body: WebhookCreate, user: SettingsEditUser, db: Session = Depends(get_db)):
    assert_feature(db, "api_access")
    secret = secrets.token_urlsafe(24)
    row = Webhook(
        id=new_id(),
        tenant_id=_tid(),
        url=body.url.strip(),
        secret_encrypted=encrypt_secret(secret) or secret,
        events=body.events or ["*"],
        enabled=True,
    )
    db.add(row)
    db.commit()
    return {"id": row.id, "url": row.url, "signingSecret": secret}


@router.delete("/webhooks/{webhook_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_webhook(webhook_id: str, _user: SettingsEditUser, db: Session = Depends(get_db)):
    assert_feature(db, "api_access")
    row = db.get(Webhook, webhook_id)
    if not row or row.tenant_id != _tid():
        raise HTTPException(status_code=404)
    db.delete(row)
    db.commit()
    return None


@router.get("/sso")
def get_sso(_user: SettingsUser, db: Session = Depends(get_db)):
    assert_feature(db, "sso")
    from app.services.oidc import get_idp

    idp = get_idp(db, _tid())
    if not idp:
        return {"configured": False}
    return {
        "configured": True,
        "issuer": idp.issuer,
        "clientId": idp.client_id,
        "scopes": idp.scopes,
        "enabled": idp.enabled,
    }


@router.put("/sso")
def put_sso(body: SsoWrite, user: SettingsEditUser, db: Session = Depends(get_db)):
    assert_feature(db, "sso")
    from app.services.oidc import get_idp

    idp = get_idp(db, _tid())
    if not idp:
        idp = TenantIdentityProvider(
            id=new_id(),
            tenant_id=_tid(),
            issuer=body.issuer.strip(),
            client_id=body.client_id.strip(),
            client_secret_encrypted=encrypt_secret(body.client_secret or "") or "",
            scopes=body.scopes,
            enabled=body.enabled,
        )
        db.add(idp)
    else:
        idp.issuer = body.issuer.strip()
        idp.client_id = body.client_id.strip()
        if body.client_secret:
            idp.client_secret_encrypted = encrypt_secret(body.client_secret) or body.client_secret
        idp.scopes = body.scopes
        idp.enabled = body.enabled
    db.commit()
    return {"ok": True}


@router.post("/data-export")
def data_export(request: Request, user: SettingsEditUser, db: Session = Depends(get_db)):
    job = request_export(db, _tid(), user.id)
    audit_from_request(
        db, request, action="privacy.export", actor_user_id=user.id, resource_id=job.id
    )
    db.commit()
    # Sync for MVP; async worker can pick up later
    run_export_job(db, job.id)
    job = db.get(PrivacyJob, job.id)
    return {"jobId": job.id, "status": job.status, "artifactPath": job.artifact_path}


@router.get("/data-export/{job_id}/download")
def download_export(job_id: str, user: SettingsEditUser, db: Session = Depends(get_db)):
    job = db.get(PrivacyJob, job_id)
    if not job or job.tenant_id != _tid() or job.job_type != "export":
        raise HTTPException(status_code=404)
    if not job.artifact_path:
        raise HTTPException(status_code=404, detail="Not ready")
    return FileResponse(job.artifact_path, filename=f"export-{job_id}.zip")


@router.post("/data-delete")
def data_delete(request: Request, user: SettingsEditUser, db: Session = Depends(get_db)):
    try:
        job = request_delete(db, _tid(), user.id)
    except ValueError as e:
        if str(e) == "legal_hold":
            raise HTTPException(status_code=403, detail="legal_hold") from e
        raise
    audit_from_request(
        db, request, action="privacy.delete_scheduled", actor_user_id=user.id, resource_id=job.id
    )
    db.commit()
    return {"jobId": job.id, "status": job.status}


@router.get("/domain")
def get_domain(_user: SettingsUser, db: Session = Depends(get_db)):
    t = db.get(Tenant, _tid())
    if not t:
        raise HTTPException(status_code=404)
    return {
        "customDomain": t.custom_domain,
        "verified": bool(t.domain_verified_at),
        "verificationToken": t.domain_verification_token,
        "verifiedAt": t.domain_verified_at,
    }


@router.put("/domain")
def put_domain(body: DomainWrite, user: SettingsEditUser, db: Session = Depends(get_db)):
    t = db.get(Tenant, _tid())
    if not t:
        raise HTTPException(status_code=404)
    domain = body.custom_domain.strip().lower()
    t.custom_domain = domain
    t.domain_verification_token = f"lcm-verify={secrets.token_urlsafe(16)}"
    t.domain_verified_at = None
    db.commit()
    return {
        "customDomain": t.custom_domain,
        "verificationToken": t.domain_verification_token,
        "txtRecord": t.domain_verification_token,
    }


@router.post("/domain/verify")
def verify_domain(user: SettingsEditUser, db: Session = Depends(get_db)):
    """Confirm custom domain ownership after TXT ``lcm-verify=…`` is published.

    Production: operators verify TXT offline or via DNS tooling; this endpoint
    marks verified when the hostname resolves (TXT automation optional).
    """
    import socket

    t = db.get(Tenant, _tid())
    if not t or not t.custom_domain or not t.domain_verification_token:
        raise HTTPException(status_code=400, detail="Domain not configured")
    try:
        socket.getaddrinfo(t.custom_domain, 443)
    except OSError as e:
        raise HTTPException(status_code=400, detail="Domain does not resolve") from e
    t.domain_verified_at = datetime.now(timezone.utc)
    db.commit()
    return {"verified": True, "verifiedAt": t.domain_verified_at, "txtHint": t.domain_verification_token}
