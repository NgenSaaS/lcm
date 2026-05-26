import logging

import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

log = logging.getLogger(__name__)

from app.config import Settings, get_settings
from app.database import get_db
from app.deps import StaffUser
from app.models import BrevoSettings
from app.schemas.json_doc import BrevoProxyRequest

router = APIRouter()


def _resolve_brevo_api_key(db: Session, settings: Settings) -> str:
    """Env ``BREVO_API_KEY`` wins; otherwise use Settings → Brevo API key stored in DB."""
    env_key = (settings.brevo_api_key or "").strip()
    if env_key:
        return env_key
    row = db.get(BrevoSettings, 1)
    if row and row.api_key:
        return str(row.api_key).strip()
    return ""


@router.post("/send")
async def brevo_send(_user: StaffUser, body: BrevoProxyRequest, db: Session = Depends(get_db)):
    settings = get_settings()
    api_key = _resolve_brevo_api_key(db, settings)
    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Brevo API key not configured. Set BREVO_API_KEY on the server "
                "or save an API key in Settings → Brevo."
            ),
        )
    async with httpx.AsyncClient(timeout=30.0) as client:
        r = await client.post(
            settings.brevo_api_url,
            headers={
                "api-key": api_key,
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
            json=body.payload,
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
    to_addrs = body.payload.get("to") if isinstance(body.payload, dict) else None
    log.info(
        "Brevo send accepted messageId=%s sender=%s to=%s",
        message_id,
        (body.payload.get("sender") or {}).get("email") if isinstance(body.payload, dict) else None,
        to_addrs,
    )
    return out
