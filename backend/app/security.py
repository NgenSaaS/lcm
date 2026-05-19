from __future__ import annotations

import hashlib
from datetime import datetime, timedelta, timezone

import bcrypt
from jose import JWTError, jwt
from passlib.context import CryptContext

from app.config import get_settings

# Passlib kept only for verifying very old hashes if needed; new hashes use bcrypt directly.
_pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
settings = get_settings()

_BCRYPT_ROUNDS = 12


def _password_digest(plain: str) -> str:
    """SHA-256 hex (64 ASCII bytes) — always safe for bcrypt's 72-byte limit."""
    return hashlib.sha256(str(plain or "").encode("utf-8")).hexdigest()


def _digest_bytes(plain: str) -> bytes:
    return _password_digest(plain).encode("ascii")


def hash_password(plain: str) -> str:
    """Hash password for storage. Input may be any length; only SHA-256 digest is bcrypt'd."""
    secret = _digest_bytes(plain)
    return bcrypt.hashpw(secret, bcrypt.gensalt(rounds=_BCRYPT_ROUNDS)).decode("ascii")


def verify_password(plain: str, hashed: str | None) -> bool:
    if not hashed:
        return False
    try:
        h = hashed.encode("ascii")
    except (UnicodeEncodeError, AttributeError):
        return False

    # Current scheme: bcrypt(SHA256(plain))
    try:
        if bcrypt.checkpw(_digest_bytes(plain), h):
            return True
    except (ValueError, TypeError):
        pass

    # Legacy: bcrypt(plain) when plain fits in 72 bytes (staff "demo", portal MD5 initial password)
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


def create_access_token(sub: str, extra: dict | None = None) -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=settings.jwt_expire_minutes)
    payload = {"sub": sub, "exp": expire}
    if extra:
        payload.update(extra)
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def decode_token(token: str) -> dict | None:
    try:
        return jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
    except JWTError:
        return None
