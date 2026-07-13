from __future__ import annotations

import hashlib
import uuid
from datetime import datetime, timedelta, timezone

import bcrypt
from jose import JWTError, jwt
from passlib.context import CryptContext

from app.config import get_settings
from app.services.token_revocation import is_jti_revoked, new_jti, revoke_jti, store_refresh_session

_pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
settings = get_settings()

_BCRYPT_ROUNDS = 12


def _password_digest(plain: str) -> str:
    return hashlib.sha256(str(plain or "").encode("utf-8")).hexdigest()


def _digest_bytes(plain: str) -> bytes:
    return _password_digest(plain).encode("ascii")


def hash_password(plain: str) -> str:
    secret = _digest_bytes(plain)
    return bcrypt.hashpw(secret, bcrypt.gensalt(rounds=_BCRYPT_ROUNDS)).decode("ascii")


def verify_password(plain: str, hashed: str | None) -> bool:
    if not hashed:
        return False
    try:
        h = hashed.encode("ascii")
    except (UnicodeEncodeError, AttributeError):
        return False

    try:
        if bcrypt.checkpw(_digest_bytes(plain), h):
            return True
    except (ValueError, TypeError):
        pass

    raw = str(plain or "").encode("utf-8")
    if len(raw) <= 72:
        try:
            if bcrypt.checkpw(raw, h):
                return True
        except (ValueError, TypeError):
            pass
        try:
            return _pwd_context.verify(plain, hashed)
        except ValueError:
            pass

    return False


def _encode(payload: dict) -> str:
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def create_access_token(sub: str, extra: dict | None = None) -> tuple[str, str, int]:
    """Return (token, jti, ttl_seconds)."""
    jti = new_jti()
    ttl = max(1, int(settings.jwt_access_expire_minutes)) * 60
    expire = datetime.now(timezone.utc) + timedelta(seconds=ttl)
    payload = {"sub": sub, "exp": expire, "jti": jti, "typ": "access"}
    if extra:
        payload.update(extra)
    return _encode(payload), jti, ttl


def create_refresh_token(sub: str, extra: dict | None = None) -> tuple[str, str, int]:
    jti = new_jti()
    ttl = max(1, int(settings.jwt_refresh_expire_days)) * 86400
    expire = datetime.now(timezone.utc) + timedelta(seconds=ttl)
    payload = {"sub": sub, "exp": expire, "jti": jti, "typ": "refresh"}
    if extra:
        payload.update(extra)
    token = _encode(payload)
    store_refresh_session(jti, sub, ttl)
    return token, jti, ttl


def decode_token(token: str) -> dict | None:
    try:
        payload = jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
    except JWTError:
        return None
    jti = payload.get("jti")
    if jti and is_jti_revoked(str(jti)):
        return None
    return payload


def revoke_access_token(payload: dict | None) -> None:
    if not payload:
        return
    jti = payload.get("jti")
    exp = payload.get("exp")
    if not jti or not exp:
        return
    try:
        exp_dt = datetime.fromtimestamp(int(exp), tz=timezone.utc)
        ttl = max(1, int((exp_dt - datetime.now(timezone.utc)).total_seconds()))
    except (TypeError, ValueError, OSError):
        ttl = max(1, int(settings.jwt_access_expire_minutes)) * 60
    revoke_jti(str(jti), ttl)


def revoke_refresh_token(payload: dict | None) -> None:
    from app.services.token_revocation import revoke_refresh_session

    if not payload:
        return
    jti = payload.get("jti")
    if jti:
        revoke_refresh_session(str(jti))
    revoke_access_token(payload)
