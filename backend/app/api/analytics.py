"""Aggregated analytics endpoints (dashboard KPIs, reports)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.crud import analytics as analytics_crud
from app.crud import reports as reports_crud
from app.database import get_read_db
from app.deps import StaffUser, require_module

router = APIRouter(prefix="/analytics", tags=["analytics"])


@router.get("/dashboard")
def get_dashboard_summary(user: StaffUser, db: Session = Depends(get_read_db)):
    sales_uid = None
    if user.role == "sales":
        sales_uid = user.id
    return analytics_crud.dashboard_summary(db, assigned_sales_user_id=sales_uid)


@router.get("/reports", dependencies=[Depends(require_module("reports"))])
def get_reports_bundle(
    _user: StaffUser,
    db: Session = Depends(get_read_db),
    preset: str | None = Query("ytd"),
    from_date: str | None = Query(None, alias="from"),
    to_date: str | None = Query(None, alias="to"),
    sales_user_id: str | None = Query(None, alias="salesUserId"),
):
    """Full reports payload for Reports page (SQL + materialized views)."""
    return reports_crud.build_reports_bundle(
        db,
        preset=preset,
        from_iso=from_date,
        to_iso=to_date,
        sales_user_id=sales_user_id or None,
    )
