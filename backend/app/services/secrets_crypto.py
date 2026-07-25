"""Encrypt/decrypt secrets at rest with Fernet (SETTINGS_ENCRYPTION_KEY)."""
from __future__ import annotations

import base64
import hashlib
import logging

from app.config import get_settings

_log = logging.getLogger(__name__)
_PREFIX = "enc:v1:"


def _fernet():
    from cryptography.fernet import Fernet

    raw = (get_settings().settings_encryption_key or "").strip()
    if not raw:
        return None
    # Accept a ready Fernet key, or derive one from an arbitrary secret string.
    try:
        if len(raw) == 44 and raw.endswith("="):
            return Fernet(raw.encode("utf-8"))
    except Exception:
        pass
    digest = hashlib.sha256(raw.encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_secret(plaintext: str | None) -> str | None:
    if plaintext is None:
        return None
    text = str(plaintext)
    if not text:
        return ""
    if text.startswith(_PREFIX):
        return text
    f = _fernet()
    if f is None:
        _log.debug("SETTINGS_ENCRYPTION_KEY unset — storing secret plaintext")
        return text
    token = f.encrypt(text.encode("utf-8")).decode("utf-8")
    return f"{_PREFIX}{token}"


def decrypt_secret(stored: str | None) -> str | None:
    if stored is None:
        return None
    text = str(stored)
    if not text:
        return ""
    if not text.startswith(_PREFIX):
        return text
    f = _fernet()
    if f is None:
        raise RuntimeError("Encrypted secret present but SETTINGS_ENCRYPTION_KEY is unset")
    raw = text[len(_PREFIX) :]
    return f.decrypt(raw.encode("utf-8")).decode("utf-8")
