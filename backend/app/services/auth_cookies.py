"""Auth cookie helpers — httpOnly access token + readable CSRF double-submit cookie."""
from __future__ import annotations

import secrets
from typing import Any

from fastapi import Response
from starlette.responses import Response as StarletteResponse

from app.config import get_settings

ACCESS_COOKIE = "lcm_access"
CSRF_COOKIE = "lcm_csrf"
REFRESH_COOKIE = "lcm_refresh"

# Host-only cookies (no Domain=) — sessions cannot cross tenant subdomains.


def _secure() -> bool:
    settings = get_settings()
    if settings.auth_cookie_secure is not None:
        return bool(settings.auth_cookie_secure)
    return settings.environment == "production"


def _cookie_common() -> dict[str, Any]:
    settings = get_settings()
    return {
        "httponly": True,
        "secure": _secure(),
        "samesite": "lax",
        "path": "/",
        "max_age": settings.jwt_expire_minutes * 60,
    }


def new_csrf_token() -> str:
    return secrets.token_urlsafe(32)


def set_auth_cookies(
    response: Response | StarletteResponse,
    *,
    access_token: str,
    csrf_token: str,
    refresh_token: str | None = None,
) -> None:
    settings = get_settings()
    common = _cookie_common()
    response.set_cookie(ACCESS_COOKIE, access_token, **common)
    # Readable by JS for double-submit CSRF header
    response.set_cookie(
        CSRF_COOKIE,
        csrf_token,
        httponly=False,
        secure=_secure(),
        samesite="lax",
        path="/",
        max_age=settings.jwt_expire_minutes * 60,
    )
    if refresh_token:
        response.set_cookie(
            REFRESH_COOKIE,
            refresh_token,
            httponly=True,
            secure=_secure(),
            samesite="lax",
            path="/",
            max_age=settings.jwt_refresh_expire_days * 86400,
        )


def clear_auth_cookies(response: Response | StarletteResponse) -> None:
    secure = _secure()
    for name in (ACCESS_COOKIE, CSRF_COOKIE, REFRESH_COOKIE):
        response.delete_cookie(name, path="/", secure=secure, samesite="lax")
