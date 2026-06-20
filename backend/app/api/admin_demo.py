import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import SettingsUser
from app.demo_seed import demo_data_status, remove_demo_data, seed_demo_data

log = logging.getLogger(__name__)

router = APIRouter()


class DemoSeedRequest(BaseModel):
    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    replace: bool = False
    code_conventions: dict[str, Any] | None = Field(default=None, alias="codeConventions")
    code_counters: dict[str, Any] | None = Field(default=None, alias="codeCounters")


@router.get("/demo-data/status")
def get_demo_data_status(_user: SettingsUser, db: Session = Depends(get_db)):
    return demo_data_status(db)


@router.post("/demo-data/seed")
def post_demo_data_seed(
    _user: SettingsUser,
    db: Session = Depends(get_db),
    body: DemoSeedRequest = DemoSeedRequest(),
):
    try:
        from app.seed_document_numbering import resolve_seed_document_numbering

        conv, counters = resolve_seed_document_numbering(
            db,
            code_conventions=body.code_conventions,
            code_counters=body.code_counters,
        )
        return seed_demo_data(
            db,
            replace=body.replace,
            code_conventions=conv,
            code_counters=counters,
        )
    except Exception as e:
        log.exception("POST /admin/demo-data/seed failed")
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(e) or type(e).__name__,
        ) from e


@router.delete("/demo-data")
def delete_demo_data(_user: SettingsUser, db: Session = Depends(get_db)):
    try:
        return remove_demo_data(db)
    except Exception as e:
        log.exception("DELETE /admin/demo-data failed")
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(e) or type(e).__name__,
        ) from e
