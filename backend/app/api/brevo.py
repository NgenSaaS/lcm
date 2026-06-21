from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import StaffUser
from app.schemas.json_doc import BrevoProxyRequest
from app.services.brevo_send import send_brevo_payload

router = APIRouter()


@router.post("/send")
async def brevo_send(_user: StaffUser, body: BrevoProxyRequest, db: Session = Depends(get_db)):
    return await send_brevo_payload(db, body.payload)
