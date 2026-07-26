"""Security utilities: rate limiting, JWT, password hashing, headers."""

from __future__ import annotations

import hashlib
import logging
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

import jwt
from fastapi import Request
from passlib.context import CryptContext
from slowapi import Limiter
from slowapi.util import get_remote_address

from app.config import get_settings

_log = logging.getLogger(__name__)
settings = get_settings()

# Password hashing
pwd_context = CryptContext(
    schemes=["bcrypt"],
    deprecated="auto",
    bcrypt__rounds=12,
)


def _prehash_password(password: str) -> str:
    """SHA-256 hex digest so bcrypt never silently truncates past 72 bytes."""
    return hashlib.sha256(password.encode("utf-8")).hexdigest()


def client_ip_key(request: Request) -> str:
    """Rate-limit key: prefer first X-Forwarded-For hop when trust is enabled."""
    if settings.trust_forwarded_for:
        xff = (request.headers.get("X-Forwarded-For") or "").strip()
        if xff:
            return xff.split(",")[0].strip() or get_remote_address(request)
        xri = (request.headers.get("X-Real-IP") or "").strip()
        if xri:
            return xri
    return get_remote_address(request)


def _limiter_storage_uri() -> str:
    if settings.testing:
        return "memory://"
    url = (settings.redis_url or "").strip()
    if url.startswith("redis://") or url.startswith("rediss://"):
        return url
    return "memory://"


limiter = Limiter(
    key_func=client_ip_key,
    default_limits=(
        [f"{settings.rate_limit_general_requests} per {settings.rate_limit_general_window_seconds} seconds"]
        if settings.rate_limit_enabled
        else []
    ),
    storage_uri=_limiter_storage_uri(),
    enabled=settings.rate_limit_enabled,
)


def hash_password(password: str) -> str:
    return pwd_context.hash(_prehash_password(password))


def verify_password(plain_password: str | None, hashed_password: str | None) -> bool:
    if not plain_password or not hashed_password:
        return False
    try:
        if pwd_context.verify(_prehash_password(plain_password), hashed_password):
            return True
    except (ValueError, TypeError):
        pass
    # Legacy hashes stored bcrypt(plain) without the SHA-256 wrap.
    try:
        return pwd_context.verify(plain_password, hashed_password)
    except (ValueError, TypeError):
        return False


def validate_password_strength(password: str) -> dict[str, bool | str | list[str]]:
    errors: list[str] = []

    if len(password) < settings.password_min_length:
        errors.append(f"Password must be at least {settings.password_min_length} characters")

    if settings.password_require_uppercase and not any(c.isupper() for c in password):
        errors.append("Password must contain at least one uppercase letter")

    if settings.password_require_numbers and not any(c.isdigit() for c in password):
        errors.append("Password must contain at least one number")

    if settings.password_require_special and not any(c in "!@#$%^&*()-_=+[]{}|;:,.<>?" for c in password):
        errors.append("Password must contain at least one special character")

    return {"valid": len(errors) == 0, "errors": errors}


def create_access_token(
    user_id: str,
    claims: dict[str, Any] | None = None,
    expires_delta: Optional[timedelta] = None,
) -> str:
    """Create JWT access token with ``sub``, ``jti``, and optional extra claims."""
    to_encode: dict[str, Any] = {
        "sub": str(user_id),
        "jti": str(uuid.uuid4()),
        "typ": "access",
    }
    if claims:
        to_encode.update({k: v for k, v in claims.items() if k not in ("sub", "exp", "iat", "jti")})
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(minutes=settings.jwt_expire_minutes)
    to_encode.update({"exp": expire, "iat": datetime.now(timezone.utc)})
    return jwt.encode(to_encode, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def create_refresh_token(user_id: str) -> str:
    expire = datetime.now(timezone.utc) + timedelta(days=settings.jwt_refresh_expire_days)
    to_encode = {
        "sub": str(user_id),
        "jti": str(uuid.uuid4()),
        "typ": "refresh",
        "exp": expire,
        "iat": datetime.now(timezone.utc),
    }
    return jwt.encode(to_encode, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def decode_token(token: str) -> dict[str, Any] | None:
    if not token:
        return None
    try:
        return jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
    except jwt.PyJWTError:
        return None


def verify_token(token: str) -> dict[str, Any]:
    from fastapi import HTTPException, status

    payload = decode_token(token)
    if payload is None:
        try:
            jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
        except jwt.ExpiredSignatureError:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token has expired",
            ) from None
        except jwt.InvalidTokenError:
            pass
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token",
        )
    return payload


_DOCS_PATH_PREFIXES = ("/docs", "/redoc")


def _is_openapi_docs_path(path: str | None) -> bool:
    if not path:
        return False
    return any(path == p or path.startswith(f"{p}/") for p in _DOCS_PATH_PREFIXES)


def get_security_headers(*, path: str | None = None) -> dict[str, str]:
    headers: dict[str, str] = {}

    if settings.enable_security_headers:
        if settings.enable_hsts and settings.environment == "production":
            headers["Strict-Transport-Security"] = (
                f"max-age={settings.hsts_max_age}; includeSubDomains; preload"
            )

        if settings.enable_csp:
            if _is_openapi_docs_path(path):
                # FastAPI Swagger/ReDoc load assets from jsdelivr and use inline init scripts.
                # Docs are disabled in production; keep the strict CSP for API responses.
                headers["Content-Security-Policy"] = (
                    f"default-src {settings.csp_default_src}; "
                    "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
                    "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
                    "img-src 'self' data: https:; "
                    "font-src 'self' https://cdn.jsdelivr.net data:; "
                    "connect-src 'self'; "
                    "frame-ancestors 'none'; "
                    "base-uri 'self'; "
                    "form-action 'self'"
                )
            else:
                # API JSON responses: no inline scripts needed
                headers["Content-Security-Policy"] = (
                    f"default-src {settings.csp_default_src}; "
                    "script-src 'self'; "
                    "style-src 'self' 'unsafe-inline'; "
                    "img-src 'self' data: https:; "
                    "font-src 'self'; "
                    "connect-src 'self'; "
                    "frame-ancestors 'none'; "
                    "base-uri 'self'; "
                    "form-action 'self'"
                )

        headers["X-Frame-Options"] = "DENY"
        headers["X-Content-Type-Options"] = "nosniff"
        headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        headers["Permissions-Policy"] = (
            "accelerometer=(), camera=(), geolocation=(), "
            "gyroscope=(), magnetometer=(), microphone=(), "
            "payment=(), usb=()"
        )

    return headers


def extract_bearer_token(request: Request) -> Optional[str]:
    auth_header = request.headers.get("Authorization")
    if not auth_header:
        return None
    parts = auth_header.split()
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    return parts[1]


# Backwards-compatible alias
extract_token_from_request = extract_bearer_token


def login_rate_limit_string() -> str:
    return (
        f"{settings.rate_limit_login_attempts}/"
        f"{settings.rate_limit_login_window_minutes}minutes"
    )


def constant_time_equal(a: str, b: str) -> bool:
    x = (a or "").encode("utf-8")
    y = (b or "").encode("utf-8")
    if not x or not y or len(x) != len(y):
        return False
    return secrets.compare_digest(x, y)
