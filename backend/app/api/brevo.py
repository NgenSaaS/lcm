from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.deps import StaffUser
from app.rate_limit import enforce_rate_limit
from app.schemas.json_doc import BrevoProxyRequest
from app.services.brevo_send import send_brevo_payload

router = APIRouter()


@router.post("/send")
async def brevo_send(
    request: Request,
    user: StaffUser,
    body: BrevoProxyRequest,
    db: Session = Depends(get_db),
):
    settings = get_settings()
    enforce_rate_limit(
        request,
        scope="brevo_send",
        limit=settings.rate_limit_brevo_send_per_minute,
        window_seconds=60,
        subject=user.id,
    )
    return await send_brevo_payload(db, body.payload)
