"""P4 NPS feedback + platform analytics funnel."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.crud.ids import new_id
from app.database import get_db
from app.deps import CurrentUser, SettingsEditUser
from app.models.privacy_growth import NpsResponse
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

router = APIRouter()


class NpsBody(BaseModel):
    score: int = Field(..., ge=0, le=10)
    comment: str | None = None

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


@router.post("/nps")
def submit_nps(body: NpsBody, user: SettingsEditUser, db: Session = Depends(get_db)):
    tid = get_current_tenant_id() or DEFAULT_TENANT_ID
    row = NpsResponse(
        id=new_id(),
        tenant_id=tid,
        user_id=user.id,
        score=body.score,
        comment=(body.comment or "")[:2000] or None,
    )
    db.add(row)
    db.commit()
    return {"id": row.id, "score": row.score}


@router.get("/nps/summary")
def nps_summary(_user: SettingsEditUser, db: Session = Depends(get_db)):
    tid = get_current_tenant_id() or DEFAULT_TENANT_ID
    avg = db.scalar(select(func.avg(NpsResponse.score)).where(NpsResponse.tenant_id == tid))
    count = db.scalar(select(func.count()).select_from(NpsResponse).where(NpsResponse.tenant_id == tid))
    return {"average": float(avg) if avg is not None else None, "count": int(count or 0)}
