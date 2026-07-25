"""Send transactional email via Brevo API (shared by proxy and server-side share flows)."""
from __future__ import annotations

import logging
from typing import Any

import httpx
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.crud import settings as settings_crud

log = logging.getLogger(__name__)

_ALLOWED_PAYLOAD_KEYS = frozenset(
    {
        "sender",
        "to",
        "cc",
        "bcc",
        "replyTo",
        "subject",
        "htmlContent",
        "textContent",
        "attachment",
        "tags",
        "params",
        "templateId",
    }
)


def resolve_brevo_api_key(db: Session, settings: Settings | None = None) -> str:
    """Env ``BREVO_API_KEY`` wins; otherwise use Settings → Brevo API key stored in DB."""
    settings = settings or get_settings()
    env_key = (settings.brevo_api_key or "").strip()
    if env_key:
        return env_key
    raw = settings_crud.get_brevo_settings_raw(db)
    return str(raw.get("apiKey") or "").strip()


def brevo_sender_from_settings(brevo: dict[str, Any]) -> dict[str, str]:
    email = str(brevo.get("senderEmail") or "").strip()
    if not email:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Brevo sender email not configured. Set it in Settings → Brevo.",
        )
    name = str(brevo.get("senderName") or brevo.get("organizationName") or "").strip()
    out: dict[str, str] = {"email": email}
    if name:
        out["name"] = name
    return out


def validate_and_sanitize_brevo_payload(
    payload: dict[str, Any],
    *,
    configured_sender: dict[str, str] | None = None,
    max_recipients: int = 50,
) -> dict[str, Any]:
    """Restrict proxy payload shape to reduce email-abuse / SSRF-style misuse."""
    if not isinstance(payload, dict):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid Brevo payload")

    clean: dict[str, Any] = {k: v for k, v in payload.items() if k in _ALLOWED_PAYLOAD_KEYS}

    to_list = clean.get("to")
    if not isinstance(to_list, list) or not to_list:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="At least one recipient is required")
    if len(to_list) > max_recipients:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Too many recipients (max {max_recipients})",
        )

    sender = clean.get("sender")
    if configured_sender:
        clean["sender"] = configured_sender
    elif not isinstance(sender, dict) or not str(sender.get("email") or "").strip():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Sender email is required")

    subject = str(clean.get("subject") or "").strip()
    if not subject and not clean.get("templateId"):
        clean["subject"] = "(no subject)"

    if not clean.get("htmlContent") and not clean.get("textContent") and not clean.get("templateId"):
        clean["htmlContent"] = "<p></p>"

    return clean


async def send_brevo_payload(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    settings = get_settings()
    api_key = resolve_brevo_api_key(db, settings)
    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Brevo API key not configured. Set BREVO_API_KEY on the server "
                "or save an API key in Settings → Brevo."
            ),
        )

    raw = settings_crud.get_brevo_settings_raw(db)
    configured: dict[str, str] | None = None
    sender_email = str(raw.get("senderEmail") or "").strip()
    if sender_email:
        configured = {"email": sender_email}
        name = str(raw.get("senderName") or raw.get("organizationName") or "").strip()
        if name:
            configured["name"] = name

    clean = validate_and_sanitize_brevo_payload(
        payload,
        configured_sender=configured,
        max_recipients=settings.brevo_max_recipients_per_send,
    )

    async with httpx.AsyncClient(timeout=60.0) as client:
        r = await client.post(
            settings.brevo_api_url,
            headers={
                "api-key": api_key,
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
            json=clean,
        )
    if r.status_code >= 400:
        try:
            detail = r.json()
        except Exception:
            detail = r.text
        log.warning("Brevo send failed status=%s detail=%s", r.status_code, detail)
        raise HTTPException(status_code=r.status_code, detail=detail)
    try:
        out = r.json()
    except Exception:
        out = {"ok": True, "raw": r.text}
    message_id = out.get("messageId") if isinstance(out, dict) else None
    to_addrs = clean.get("to") if isinstance(clean, dict) else None
    log.info(
        "Brevo send accepted messageId=%s sender=%s to=%s",
        message_id,
        (clean.get("sender") or {}).get("email") if isinstance(clean, dict) else None,
        to_addrs,
    )
    return out
