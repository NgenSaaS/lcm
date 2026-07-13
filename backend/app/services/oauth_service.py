"""OAuth 2.0 / OIDC — Google Workspace and Microsoft Azure AD."""
from __future__ import annotations

import secrets
from typing import Any
from urllib.parse import urlencode

import httpx
from fastapi import HTTPException, status
from jose import jwt
from jose.exceptions import JWTError

from app.config import Settings, get_settings
from app.models import User
from app.redis_cache import cache_get, cache_set
from app.services.token_revocation import store_oauth_exchange

_STAFF_ROLES = frozenset({"admin", "sales", "pricing", "boss"})
_STATE_TTL = 600
_STATE_PREFIX = "oauth:state:"

_GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth"
_GOOGLE_TOKEN = "https://oauth2.googleapis.com/token"
_GOOGLE_JWKS = "https://www.googleapis.com/oauth2/v3/certs"


def _azure_authority(tenant: str) -> str:
    t = (tenant or "common").strip()
    return f"https://login.microsoftonline.com/{t}"


def list_oauth_providers(settings: Settings | None = None) -> list[dict[str, str]]:
    settings = settings or get_settings()
    out: list[dict[str, str]] = []
    if settings.oauth_google_enabled and settings.oauth_google_client_id:
        out.append({"id": "google", "name": "Google Workspace", "label": "Sign in with Google"})
    if settings.oauth_azure_enabled and settings.oauth_azure_client_id:
        out.append({"id": "azure", "name": "Microsoft Azure AD", "label": "Sign in with Microsoft"})
    return out


def _callback_url(settings: Settings, provider: str) -> str:
    base = settings.oauth_redirect_base_url.rstrip("/")
    return f"{base}/api/auth/oauth/{provider}/callback"


def _frontend_return_url(settings: Settings, return_to: str | None) -> str:
    if return_to and return_to.startswith(settings.oauth_frontend_base_url):
        return return_to
    return f"{settings.oauth_frontend_base_url.rstrip('/')}/login/oauth-callback"


def build_oauth_start_url(provider: str, return_to: str | None = None) -> str:
    settings = get_settings()
    provider = provider.lower().strip()
    if provider not in ("google", "azure"):
        raise HTTPException(status_code=400, detail="Unsupported OAuth provider")

    if provider == "google" and not (settings.oauth_google_enabled and settings.oauth_google_client_id):
        raise HTTPException(status_code=503, detail="Google sign-in is not configured")
    if provider == "azure" and not (settings.oauth_azure_enabled and settings.oauth_azure_client_id):
        raise HTTPException(status_code=503, detail="Microsoft sign-in is not configured")

    state = secrets.token_urlsafe(32)
    cache_set(
        f"{_STATE_PREFIX}{state}",
        {
            "provider": provider,
            "return_to": _frontend_return_url(settings, return_to),
        },
        ttl=_STATE_TTL,
    )

    redirect_uri = _callback_url(settings, provider)
    if provider == "google":
        params = {
            "client_id": settings.oauth_google_client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": "openid email profile",
            "state": state,
            "access_type": "online",
            "prompt": "select_account",
        }
        return f"{_GOOGLE_AUTH}?{urlencode(params)}"

    params = {
        "client_id": settings.oauth_azure_client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "response_mode": "query",
    }
    return f"{_azure_authority(settings.oauth_azure_tenant)}/oauth2/v2.0/authorize?{urlencode(params)}"


async def _exchange_code(provider: str, code: str) -> dict[str, Any]:
    settings = get_settings()
    redirect_uri = _callback_url(settings, provider)
    async with httpx.AsyncClient(timeout=30.0) as client:
        if provider == "google":
            r = await client.post(
                _GOOGLE_TOKEN,
                data={
                    "code": code,
                    "client_id": settings.oauth_google_client_id,
                    "client_secret": settings.oauth_google_client_secret,
                    "redirect_uri": redirect_uri,
                    "grant_type": "authorization_code",
                },
            )
        else:
            r = await client.post(
                f"{_azure_authority(settings.oauth_azure_tenant)}/oauth2/v2.0/token",
                data={
                    "code": code,
                    "client_id": settings.oauth_azure_client_id,
                    "client_secret": settings.oauth_azure_client_secret,
                    "redirect_uri": redirect_uri,
                    "grant_type": "authorization_code",
                    "scope": "openid email profile",
                },
            )
    if r.status_code >= 400:
        raise HTTPException(status_code=502, detail="OAuth token exchange failed")
    return r.json()


async def _fetch_jwks(provider: str) -> dict[str, Any]:
    settings = get_settings()
    url = _GOOGLE_JWKS if provider == "google" else (
        f"{_azure_authority(settings.oauth_azure_tenant)}/discovery/v2.0/keys"
    )
    async with httpx.AsyncClient(timeout=20.0) as client:
        r = await client.get(url)
    r.raise_for_status()
    return r.json()


def _email_from_claims(claims: dict[str, Any]) -> str:
    email = str(claims.get("email") or claims.get("preferred_username") or "").strip().lower()
    if not email:
        raise HTTPException(status_code=401, detail="OAuth account did not return an email address")
    if claims.get("email_verified") is False:
        raise HTTPException(status_code=401, detail="OAuth email is not verified")
    return email


async def _verify_id_token(provider: str, id_token: str) -> dict[str, Any]:
    settings = get_settings()
    jwks = await _fetch_jwks(provider)
    try:
        if provider == "google":
            return jwt.decode(
                id_token,
                jwks,
                algorithms=["RS256"],
                audience=settings.oauth_google_client_id,
            )
        return jwt.decode(
            id_token,
            jwks,
            algorithms=["RS256"],
            audience=settings.oauth_azure_client_id,
        )
    except JWTError as exc:
        raise HTTPException(status_code=401, detail="Invalid OAuth identity token") from exc


async def handle_oauth_callback(provider: str, code: str, state: str) -> str:
    """Validate OAuth callback and return frontend redirect URL with one-time exchange code."""
    settings = get_settings()
    provider = provider.lower().strip()
    cached = cache_get(f"{_STATE_PREFIX}{state}")
    if not cached or cached.get("provider") != provider:
        raise HTTPException(status_code=400, detail="Invalid or expired OAuth state")

    token_data = await _exchange_code(provider, code)
    id_token = token_data.get("id_token")
    if not id_token:
        raise HTTPException(status_code=502, detail="OAuth provider did not return an ID token")

    claims = await _verify_id_token(provider, id_token)
    email = _email_from_claims(claims)

    exchange = secrets.token_urlsafe(32)
    store_oauth_exchange(
        exchange,
        {"email": email, "provider": provider, "sub": claims.get("sub")},
    )

    return_to = str(cached.get("return_to") or _frontend_return_url(settings, None))
    sep = "&" if "?" in return_to else "?"
    return f"{return_to}{sep}exchange_code={exchange}"


def resolve_oauth_user(db, email: str) -> User:
    from sqlalchemy import select

    user = db.execute(select(User).where(User.email == email)).scalar_one_or_none()
    if not user:
        raise HTTPException(
            status_code=403,
            detail="No CRM account exists for this email. Contact your administrator.",
        )
    if user.role not in _STAFF_ROLES:
        raise HTTPException(
            status_code=403,
            detail="Single sign-on is available for staff accounts only.",
        )
    return user
