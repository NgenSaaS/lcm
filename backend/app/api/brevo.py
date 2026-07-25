from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.deps import AdminUser
from app.schemas.json_doc import BrevoProxyRequest
from app.security import limiter
from app.services.brevo_send import send_brevo_payload

router = APIRouter()


@router.post("/send")
@limiter.limit(lambda: get_settings().rate_limit_brevo_send)
async def brevo_send(
    request: Request,
    _user: AdminUser,
    body: BrevoProxyRequest,
    db: Session = Depends(get_db),
):
    """Admin/boss only — reduces arbitrary email-send abuse."""
    return await send_brevo_payload(db, body.payload)
