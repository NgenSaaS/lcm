"""Tenant privacy export / delete jobs."""
from __future__ import annotations

import csv
import io
import json
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.crud.ids import new_id
from app.models import Client, Enquiry, Invoice, Quotation, Shipment, User
from app.models.privacy_growth import PrivacyJob
from app.models.tenant import Tenant


def request_export(db: Session, tenant_id: str, user_id: str | None) -> PrivacyJob:
    job = PrivacyJob(
        id=new_id(),
        tenant_id=tenant_id,
        job_type="export",
        status="queued",
        requested_by_user_id=user_id,
    )
    db.add(job)
    db.flush()
    return job


def request_delete(db: Session, tenant_id: str, user_id: str | None) -> PrivacyJob:
    tenant = db.get(Tenant, tenant_id)
    if tenant and tenant.legal_hold:
        raise ValueError("legal_hold")
    if tenant:
        tenant.deletion_scheduled_at = datetime.now(timezone.utc) + timedelta(days=14)
    job = PrivacyJob(
        id=new_id(),
        tenant_id=tenant_id,
        job_type="delete",
        status="scheduled",
        requested_by_user_id=user_id,
    )
    db.add(job)
    db.flush()
    return job


def run_export_job(db: Session, job_id: str) -> PrivacyJob | None:
    job = db.get(PrivacyJob, job_id)
    if not job or job.job_type != "export":
        return None
    job.status = "running"
    db.commit()
    tid = job.tenant_id
    root = Path("uploads") / "exports" / tid
    root.mkdir(parents=True, exist_ok=True)
    out_path = root / f"{job.id}.zip"

    def _rows(model):
        return [
            {c.name: getattr(r, c.name) for c in model.__table__.columns}
            for r in db.scalars(select(model).where(model.tenant_id == tid)).all()
        ]

    payload = {
        "clients": _rows(Client),
        "enquiries": _rows(Enquiry),
        "quotations": _rows(Quotation),
        "invoices": _rows(Invoice),
        "shipments": _rows(Shipment),
        "users": [
            {
                "id": u.id,
                "email": u.email,
                "name": u.name,
                "role": u.role,
            }
            for u in db.scalars(select(User).where(User.tenant_id == tid)).all()
        ],
        "uploadsManifest": [],
    }
    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("export.json", json.dumps(payload, default=str, indent=2))
        for name, rows in payload.items():
            if name == "uploadsManifest" or not isinstance(rows, list):
                continue
            buf = io.StringIO()
            if rows:
                w = csv.DictWriter(buf, fieldnames=list(rows[0].keys()))
                w.writeheader()
                for row in rows:
                    w.writerow({k: ("" if v is None else v) for k, v in row.items()})
            zf.writestr(f"{name}.csv", buf.getvalue())
    job.status = "completed"
    job.artifact_path = str(out_path)
    job.completed_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(job)
    return job
