"""TOTP MFA helpers."""
from __future__ import annotations

from datetime import datetime, timezone

import pyotp
from sqlalchemy.orm import Session

from app.models.identity import UserMfaSecret
from app.services.secrets_crypto import decrypt_secret, encrypt_secret


def generate_totp_secret() -> str:
    return pyotp.random_base32()


def provisioning_uri(*, email: str, secret: str, issuer: str = "Logistics CRM") -> str:
    return pyotp.TOTP(secret).provisioning_uri(name=email, issuer_name=issuer)


def verify_totp(secret: str, code: str) -> bool:
    totp = pyotp.TOTP(secret)
    return bool(totp.verify(str(code or "").strip(), valid_window=1))


def get_mfa_row(db: Session, user_id: str) -> UserMfaSecret | None:
    return db.get(UserMfaSecret, user_id)


def mfa_is_enabled(db: Session, user_id: str) -> bool:
    row = get_mfa_row(db, user_id)
    return bool(row and row.enabled)


def verify_user_mfa(db: Session, user_id: str, code: str) -> bool:
    row = get_mfa_row(db, user_id)
    if not row or not row.enabled:
        return False
    secret = decrypt_secret(row.secret_encrypted) or ""
    return verify_totp(secret, code)


def store_pending_secret(db: Session, user_id: str, tenant_id: str | None, secret: str) -> UserMfaSecret:
    row = db.get(UserMfaSecret, user_id)
    enc = encrypt_secret(secret) or secret
    if row is None:
        row = UserMfaSecret(
            user_id=user_id,
            tenant_id=tenant_id,
            secret_encrypted=enc,
            enabled=False,
        )
        db.add(row)
    else:
        row.secret_encrypted = enc
        row.enabled = False
        row.enabled_at = None
        row.tenant_id = tenant_id
    db.flush()
    return row


def enable_mfa(db: Session, user_id: str, code: str) -> bool:
    row = get_mfa_row(db, user_id)
    if not row:
        return False
    secret = decrypt_secret(row.secret_encrypted) or ""
    if not verify_totp(secret, code):
        return False
    row.enabled = True
    row.enabled_at = datetime.now(timezone.utc)
    db.flush()
    return True


def disable_mfa(db: Session, user_id: str) -> None:
    row = get_mfa_row(db, user_id)
    if row:
        db.delete(row)
        db.flush()
