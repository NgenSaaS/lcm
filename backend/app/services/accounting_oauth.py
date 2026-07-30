"""OAuth helpers for QuickBooks Online and Zoho Books."""
from __future__ import annotations

import hashlib
import hmac
import secrets
import time
from typing import Any
from urllib.parse import urlencode

import httpx

from app.config import get_settings
from app.services.accounting_providers.zoho_books import DC_ACCOUNTS


def _sign_state(tenant_id: str, provider: str, nonce: str) -> str:
    raw = f"{tenant_id}:{provider}:{nonce}:{int(time.time())}"
    key = (get_settings().jwt_secret or "state").encode()
    sig = hmac.new(key, raw.encode(), hashlib.sha256).hexdigest()[:16]
    return f"{raw}:{sig}"


def parse_state(state: str) -> tuple[str, str, str]:
    parts = (state or "").split(":")
    if len(parts) < 5:
        raise ValueError("Invalid OAuth state")
    tenant_id, provider, nonce, ts, sig = parts[0], parts[1], parts[2], parts[3], parts[4]
    expected = _sign_state(tenant_id, provider, nonce).split(":")[-1]
    # re-sign with same ts embedded — verify by reconstructing
    raw = f"{tenant_id}:{provider}:{nonce}:{ts}"
    key = (get_settings().jwt_secret or "state").encode()
    check = hmac.new(key, raw.encode(), hashlib.sha256).hexdigest()[:16]
    if not hmac.compare_digest(check, sig):
        raise ValueError("Invalid OAuth state signature")
    if abs(time.time() - int(ts)) > 900:
        raise ValueError("OAuth state expired")
    return tenant_id, provider, nonce


def make_state(tenant_id: str, provider: str) -> str:
    return _sign_state(tenant_id, provider, secrets.token_urlsafe(8))


def quickbooks_authorize_url(tenant_id: str) -> dict[str, str]:
    cfg = get_settings()
    if not cfg.quickbooks_client_id or not cfg.quickbooks_redirect_uri:
        raise ValueError("Set QUICKBOOKS_CLIENT_ID and QUICKBOOKS_REDIRECT_URI")
    state = make_state(tenant_id, "quickbooks")
    params = {
        "client_id": cfg.quickbooks_client_id,
        "redirect_uri": cfg.quickbooks_redirect_uri,
        "response_type": "code",
        "scope": "com.intuit.quickbooks.accounting",
        "state": state,
    }
    return {
        "url": f"https://appcenter.intuit.com/connect/oauth2?{urlencode(params)}",
        "state": state,
    }


def quickbooks_exchange_code(code: str) -> dict[str, Any]:
    cfg = get_settings()
    import base64

    basic = base64.b64encode(
        f"{cfg.quickbooks_client_id}:{cfg.quickbooks_client_secret}".encode()
    ).decode()
    with httpx.Client(timeout=30.0) as client:
        r = client.post(
            "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer",
            data={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": cfg.quickbooks_redirect_uri,
            },
            headers={
                "Authorization": f"Basic {basic}",
                "Accept": "application/json",
                "Content-Type": "application/x-www-form-urlencoded",
            },
        )
        if r.status_code >= 400:
            raise RuntimeError(f"QBO token exchange failed: {r.status_code} {r.text[:400]}")
        return r.json()


def zoho_authorize_url(tenant_id: str, data_center: str = "in") -> dict[str, str]:
    cfg = get_settings()
    if not cfg.zoho_client_id or not cfg.zoho_redirect_uri:
        raise ValueError("Set ZOHO_CLIENT_ID and ZOHO_REDIRECT_URI")
    dc = (data_center or "in").lower()
    accounts = DC_ACCOUNTS.get(dc, DC_ACCOUNTS["in"])
    state = make_state(tenant_id, f"zoho_books__{dc}")
    params = {
        "scope": "ZohoBooks.fullaccess.all",
        "client_id": cfg.zoho_client_id,
        "response_type": "code",
        "access_type": "offline",
        "redirect_uri": cfg.zoho_redirect_uri,
        "state": state,
    }
    return {"url": f"{accounts}/oauth/v2/auth?{urlencode(params)}", "state": state}


def zoho_exchange_code(code: str, data_center: str = "in") -> dict[str, Any]:
    cfg = get_settings()
    dc = (data_center or "in").lower()
    accounts = DC_ACCOUNTS.get(dc, DC_ACCOUNTS["in"])
    with httpx.Client(timeout=30.0) as client:
        r = client.post(
            f"{accounts}/oauth/v2/token",
            params={
                "grant_type": "authorization_code",
                "client_id": cfg.zoho_client_id,
                "client_secret": cfg.zoho_client_secret,
                "redirect_uri": cfg.zoho_redirect_uri,
                "code": code,
            },
        )
        if r.status_code >= 400:
            raise RuntimeError(f"Zoho token exchange failed: {r.status_code} {r.text[:400]}")
        return r.json()


def xero_authorize_url(tenant_id: str) -> dict[str, str]:
    cfg = get_settings()
    if not cfg.xero_client_id or not cfg.xero_redirect_uri:
        raise ValueError("Set XERO_CLIENT_ID and XERO_REDIRECT_URI")
    state = make_state(tenant_id, "xero")
    params = {
        "response_type": "code",
        "client_id": cfg.xero_client_id,
        "redirect_uri": cfg.xero_redirect_uri,
        "scope": " ".join(
            [
                "openid",
                "profile",
                "email",
                "accounting.transactions",
                "accounting.contacts",
                "accounting.settings.read",
                "offline_access",
            ]
        ),
        "state": state,
    }
    return {
        "url": f"https://login.xero.com/identity/connect/authorize?{urlencode(params)}",
        "state": state,
    }


def xero_exchange_code(code: str) -> dict[str, Any]:
    cfg = get_settings()
    with httpx.Client(timeout=30.0) as client:
        r = client.post(
            "https://identity.xero.com/connect/token",
            data={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": cfg.xero_redirect_uri,
            },
            auth=(cfg.xero_client_id, cfg.xero_client_secret),
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )
        if r.status_code >= 400:
            raise RuntimeError(f"Xero token exchange failed: {r.status_code} {r.text[:400]}")
        return r.json()


def xero_fetch_tenant_id(access_token: str) -> str | None:
    """Return the first connected Xero organisation tenantId."""
    with httpx.Client(timeout=30.0) as client:
        r = client.get(
            "https://api.xero.com/connections",
            headers={
                "Authorization": f"Bearer {access_token}",
                "Accept": "application/json",
            },
        )
        if r.status_code >= 400:
            raise RuntimeError(f"Xero connections failed: {r.status_code} {r.text[:400]}")
        rows = r.json() if r.content else []
        if not isinstance(rows, list) or not rows:
            return None
        tid = rows[0].get("tenantId") or rows[0].get("id")
        return str(tid) if tid else None
