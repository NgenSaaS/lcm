"""OIDC authorization-code helpers (httpx + discovery)."""
from __future__ import annotations

import secrets
from typing import Any
from urllib.parse import urlencode

import httpx
from sqlalchemy.orm import Session

from app.models.identity import TenantIdentityProvider
from app.services.secrets_crypto import decrypt_secret


def get_idp(db: Session, tenant_id: str) -> TenantIdentityProvider | None:
    from sqlalchemy import select

    return db.scalar(
        select(TenantIdentityProvider).where(TenantIdentityProvider.tenant_id == tenant_id)
    )


def discovery(issuer: str) -> dict[str, Any]:
    base = issuer.rstrip("/")
    url = f"{base}/.well-known/openid-configuration"
    with httpx.Client(timeout=15.0) as client:
        r = client.get(url)
        r.raise_for_status()
        return r.json()


def build_authorize_url(
    *,
    issuer: str,
    client_id: str,
    redirect_uri: str,
    state: str,
    scopes: str,
) -> str:
    meta = discovery(issuer)
    auth_ep = meta["authorization_endpoint"]
    q = urlencode(
        {
            "response_type": "code",
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "scope": scopes or "openid email profile",
            "state": state,
        }
    )
    return f"{auth_ep}?{q}"


def exchange_code(
    *,
    issuer: str,
    client_id: str,
    client_secret: str,
    code: str,
    redirect_uri: str,
) -> dict[str, Any]:
    meta = discovery(issuer)
    token_ep = meta["token_endpoint"]
    with httpx.Client(timeout=15.0) as client:
        r = client.post(
            token_ep,
            data={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": redirect_uri,
                "client_id": client_id,
                "client_secret": client_secret,
            },
            headers={"Accept": "application/json"},
        )
        r.raise_for_status()
        return r.json()


def fetch_userinfo(issuer: str, access_token: str) -> dict[str, Any]:
    meta = discovery(issuer)
    ep = meta.get("userinfo_endpoint")
    if not ep:
        return {}
    with httpx.Client(timeout=15.0) as client:
        r = client.get(ep, headers={"Authorization": f"Bearer {access_token}"})
        r.raise_for_status()
        return r.json()


def idp_client_secret(idp: TenantIdentityProvider) -> str:
    return decrypt_secret(idp.client_secret_encrypted) or ""


def new_oidc_state() -> str:
    return secrets.token_urlsafe(24)
