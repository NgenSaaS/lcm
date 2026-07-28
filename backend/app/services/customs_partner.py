"""Customs partner adapter — handoff payloads + inbound status (no ICEGATE login)."""
from __future__ import annotations

import hashlib
import hmac
import logging
from datetime import datetime, timezone
from typing import Any, Protocol

import httpx
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.crud.ids import new_id
from app.models.client import Client
from app.models.customs_job import (
    CUSTOMS_DIRECTIONS,
    CUSTOMS_JOB_STATUSES,
    CUSTOMS_PROVIDERS,
    CustomsJob,
    CustomsPartnerSettings,
)
from app.models.enquiry import Enquiry
from app.services.audit import record_audit
from app.services.secrets_crypto import decrypt_secret, encrypt_secret
from app.services.webhooks import emit_webhook
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

_log = logging.getLogger(__name__)

DEFAULT_DOC_CHECKLIST = [
    {"code": "commercial_invoice", "label": "Commercial invoice", "attached": False},
    {"code": "packing_list", "label": "Packing list", "attached": False},
    {"code": "bill_of_lading", "label": "Bill of lading / AWB", "attached": False},
    {"code": "msds", "label": "MSDS (if DG)", "attached": False},
    {"code": "certificate_of_origin", "label": "Certificate of origin", "attached": False},
]


def _tid() -> str:
    return get_current_tenant_id() or DEFAULT_TENANT_ID


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def append_status_history(job: CustomsJob, status: str, *, note: str | None = None) -> None:
    hist = list(job.status_history or [])
    hist.append({"status": status, "at": _now_iso(), "note": note})
    job.status_history = hist


def job_to_api(job: CustomsJob, settings: CustomsPartnerSettings | None = None) -> dict[str, Any]:
    portal = None
    if settings and settings.portal_url_template:
        portal = (
            settings.portal_url_template.replace("{jobId}", job.id)
            .replace("{partnerJobId}", job.partner_job_id or "")
            .replace("{icegateRef}", job.icegate_ref or "")
        )
    return {
        "id": job.id,
        "enquiryId": job.enquiry_id,
        "shipmentId": job.shipment_id,
        "clientId": job.client_id,
        "direction": job.direction,
        "status": job.status,
        "provider": job.provider,
        "partnerJobId": job.partner_job_id,
        "billOfEntryNo": job.bill_of_entry_no,
        "shippingBillNo": job.shipping_bill_no,
        "icegateRef": job.icegate_ref,
        "chaName": job.cha_name,
        "iecCode": job.iec_code,
        "payloadSnapshot": job.payload_snapshot,
        "docChecklist": job.doc_checklist or [],
        "statusHistory": job.status_history or [],
        "notes": job.notes,
        "portalUrl": portal,
        "handedOffAt": job.handed_off_at,
        "createdBy": job.created_by,
        "createdAt": job.created_at,
        "updatedAt": job.updated_at,
    }


def get_partner_settings(db: Session, tenant_id: str | None = None) -> CustomsPartnerSettings:
    tid = tenant_id or _tid()
    row = db.get(CustomsPartnerSettings, tid)
    if row:
        return row
    row = CustomsPartnerSettings(tenant_id=tid, provider="manual", enabled=True)
    db.add(row)
    db.flush()
    return row


def settings_to_api(row: CustomsPartnerSettings) -> dict[str, Any]:
    return {
        "provider": row.provider,
        "enabled": row.enabled,
        "handoffUrl": row.handoff_url,
        "portalUrlTemplate": row.portal_url_template,
        "webhookSecretConfigured": bool(row.webhook_secret_encrypted),
        "updatedAt": row.updated_at,
    }


def update_partner_settings(
    db: Session,
    *,
    provider: str | None = None,
    enabled: bool | None = None,
    handoff_url: str | None = None,
    portal_url_template: str | None = None,
    webhook_secret: str | None = None,
) -> CustomsPartnerSettings:
    row = get_partner_settings(db)
    if provider is not None:
        if provider not in CUSTOMS_PROVIDERS:
            raise ValueError(f"provider must be one of {CUSTOMS_PROVIDERS}")
        row.provider = provider
    if enabled is not None:
        row.enabled = bool(enabled)
    if handoff_url is not None:
        row.handoff_url = handoff_url.strip() or None
    if portal_url_template is not None:
        row.portal_url_template = portal_url_template.strip() or None
    if webhook_secret is not None and webhook_secret.strip():
        row.webhook_secret_encrypted = encrypt_secret(webhook_secret.strip())
    row.updated_at = datetime.now(timezone.utc)
    db.flush()
    return row


def build_enquiry_snapshot(db: Session, enquiry: Enquiry) -> dict[str, Any]:
    client = db.get(Client, enquiry.client_id) if enquiry.client_id else None
    return {
        "enquiryId": enquiry.id,
        "enquiryNumber": getattr(enquiry, "enquiry_id", None),
        "clientId": enquiry.client_id,
        "clientName": client.client_name if client else None,
        "gstTaxId": enquiry.gst_tax_id or (client.gst_tax_id if client else None),
        "iecCode": getattr(client, "iec_code", None) if client else None,
        "hsCode": enquiry.hs_code,
        "commodityDescription": enquiry.commodity_description,
        "incoterm": enquiry.incoterm_code,
        "modeType": enquiry.mode_type_code,
        "shipmentType": enquiry.shipment_type_code,
        "customsClearanceOrigin": enquiry.customs_clearance_origin,
        "customsClearanceDestination": enquiry.customs_clearance_destination,
        "originCountry": enquiry.origin_country_code,
        "destCountry": enquiry.dest_country_code,
        "originPort": enquiry.origin_port_code,
        "destPort": enquiry.dest_port_code,
        "originCity": enquiry.origin_city,
        "destCity": enquiry.dest_city,
        "grossWeightKg": float(enquiry.gross_weight_kg) if enquiry.gross_weight_kg is not None else None,
        "volumeCbm": float(enquiry.volume_cbm) if enquiry.volume_cbm is not None else None,
        "dangerousGoods": enquiry.dangerous_goods,
        "unNumber": enquiry.un_number,
        "imoClass": enquiry.imo_class,
    }


def infer_direction(enquiry: Enquiry) -> str:
    if enquiry.customs_clearance_destination and not enquiry.customs_clearance_origin:
        return "import"
    if enquiry.customs_clearance_origin and not enquiry.customs_clearance_destination:
        return "export"
    return "import"


def create_job_from_enquiry(
    db: Session,
    *,
    enquiry_id: str,
    direction: str | None = None,
    cha_name: str | None = None,
    notes: str | None = None,
    actor_user_id: str | None = None,
) -> CustomsJob:
    enquiry = db.get(Enquiry, enquiry_id)
    if not enquiry or enquiry.tenant_id != _tid():
        raise LookupError("Enquiry not found")
    settings = get_partner_settings(db)
    d = (direction or infer_direction(enquiry)).lower()
    if d not in CUSTOMS_DIRECTIONS:
        raise ValueError(f"direction must be one of {CUSTOMS_DIRECTIONS}")
    client = db.get(Client, enquiry.client_id) if enquiry.client_id else None
    job = CustomsJob(
        id=f"cj_{new_id().replace('-', '')[:20]}",
        tenant_id=_tid(),
        enquiry_id=enquiry.id,
        client_id=enquiry.client_id,
        direction=d,
        status="draft",
        provider=settings.provider or "manual",
        cha_name=cha_name,
        iec_code=getattr(client, "iec_code", None) if client else None,
        payload_snapshot=build_enquiry_snapshot(db, enquiry),
        doc_checklist=list(DEFAULT_DOC_CHECKLIST),
        status_history=[{"status": "draft", "at": _now_iso(), "note": "created"}],
        notes=notes,
        created_by=actor_user_id,
    )
    db.add(job)
    db.flush()
    record_audit(
        db,
        action="customs.job_created",
        actor_user_id=actor_user_id,
        resource_type="customs_job",
        resource_id=job.id,
        metadata={"enquiryId": enquiry.id, "direction": d},
    )
    return job


def create_job(
    db: Session,
    *,
    direction: str = "import",
    enquiry_id: str | None = None,
    shipment_id: str | None = None,
    client_id: str | None = None,
    cha_name: str | None = None,
    iec_code: str | None = None,
    notes: str | None = None,
    actor_user_id: str | None = None,
) -> CustomsJob:
    if enquiry_id:
        return create_job_from_enquiry(
            db,
            enquiry_id=enquiry_id,
            direction=direction,
            cha_name=cha_name,
            notes=notes,
            actor_user_id=actor_user_id,
        )
    d = direction.lower()
    if d not in CUSTOMS_DIRECTIONS:
        raise ValueError(f"direction must be one of {CUSTOMS_DIRECTIONS}")
    settings = get_partner_settings(db)
    job = CustomsJob(
        id=f"cj_{new_id().replace('-', '')[:20]}",
        tenant_id=_tid(),
        enquiry_id=None,
        shipment_id=shipment_id,
        client_id=client_id,
        direction=d,
        status="draft",
        provider=settings.provider or "manual",
        cha_name=cha_name,
        iec_code=iec_code,
        payload_snapshot={"clientId": client_id, "shipmentId": shipment_id},
        doc_checklist=list(DEFAULT_DOC_CHECKLIST),
        status_history=[{"status": "draft", "at": _now_iso(), "note": "created"}],
        notes=notes,
        created_by=actor_user_id,
    )
    db.add(job)
    db.flush()
    record_audit(
        db,
        action="customs.job_created",
        actor_user_id=actor_user_id,
        resource_type="customs_job",
        resource_id=job.id,
        metadata={"direction": d},
    )
    return job


def get_owned_job(db: Session, job_id: str) -> CustomsJob | None:
    job = db.get(CustomsJob, job_id)
    if not job or job.tenant_id != _tid():
        return None
    return job


def find_job_for_enquiry(db: Session, enquiry_id: str) -> CustomsJob | None:
    return db.scalar(
        select(CustomsJob)
        .where(CustomsJob.tenant_id == _tid(), CustomsJob.enquiry_id == enquiry_id)
        .order_by(CustomsJob.created_at.desc())
        .limit(1)
    )


def handoff_payload(job: CustomsJob) -> dict[str, Any]:
    return {
        "event": "customs.job_handed_off",
        "jobId": job.id,
        "tenantId": job.tenant_id,
        "direction": job.direction,
        "status": "handed_off",
        "partnerJobId": job.partner_job_id,
        "chaName": job.cha_name,
        "iecCode": job.iec_code,
        "enquiryId": job.enquiry_id,
        "shipmentId": job.shipment_id,
        "clientId": job.client_id,
        "snapshot": job.payload_snapshot or {},
        "docChecklist": job.doc_checklist or [],
        "handedOffAt": _now_iso(),
    }


class CustomsPartner(Protocol):
    def handoff(self, db: Session, job: CustomsJob, settings: CustomsPartnerSettings) -> dict[str, Any]:
        ...


class ManualPartner:
    """No outbound HTTP — ops shares payload manually; still emits LCM webhooks."""

    def handoff(self, db: Session, job: CustomsJob, settings: CustomsPartnerSettings) -> dict[str, Any]:
        return {"delivered": False, "mode": "manual", "payload": handoff_payload(job)}


class GenericWebhookPartner:
    """POST JSON handoff to configured partner URL with HMAC signature."""

    def handoff(self, db: Session, job: CustomsJob, settings: CustomsPartnerSettings) -> dict[str, Any]:
        url = (settings.handoff_url or "").strip()
        payload = handoff_payload(job)
        if not url:
            return {"delivered": False, "mode": "generic_webhook", "reason": "handoff_url_unset", "payload": payload}
        body = __import__("json").dumps(payload, default=str).encode("utf-8")
        headers = {
            "Content-Type": "application/json",
            "X-LCM-Event": "customs.job_handed_off",
            "X-LCM-Job-Id": job.id,
        }
        secret = decrypt_secret(settings.webhook_secret_encrypted) if settings.webhook_secret_encrypted else None
        if secret:
            headers["X-LCM-Signature"] = hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()
        try:
            with httpx.Client(timeout=20.0) as client:
                resp = client.post(url, content=body, headers=headers)
            return {
                "delivered": resp.is_success,
                "mode": "generic_webhook",
                "statusCode": resp.status_code,
                "payload": payload,
            }
        except Exception as e:
            _log.warning("customs handoff POST failed job=%s: %s", job.id, e)
            return {"delivered": False, "mode": "generic_webhook", "error": str(e), "payload": payload}


def get_partner(provider: str) -> CustomsPartner:
    if provider == "generic_webhook":
        return GenericWebhookPartner()
    return ManualPartner()


def handoff_job(
    db: Session,
    job: CustomsJob,
    *,
    actor_user_id: str | None = None,
) -> dict[str, Any]:
    settings = get_partner_settings(db)
    if not settings.enabled:
        raise ValueError("Customs partner integration is disabled")
    partner = get_partner(settings.provider or job.provider or "manual")
    result = partner.handoff(db, job, settings)
    job.status = "handed_off"
    job.provider = settings.provider or job.provider
    job.handed_off_at = datetime.now(timezone.utc)
    append_status_history(job, "handed_off", note="handed off to partner")
    emit_webhook(db, job.tenant_id, "customs.job_handed_off", handoff_payload(job))
    record_audit(
        db,
        action="customs.job_handed_off",
        actor_user_id=actor_user_id,
        resource_type="customs_job",
        resource_id=job.id,
        metadata={"provider": job.provider, "delivered": result.get("delivered")},
    )
    db.flush()
    return result


def verify_partner_signature(settings: CustomsPartnerSettings, body: bytes, signature: str | None) -> bool:
    if not signature:
        return False
    stored = decrypt_secret(settings.webhook_secret_encrypted) if settings.webhook_secret_encrypted else None
    if not stored:
        return False
    digest = hmac.new(stored.encode("utf-8"), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(digest, signature)


def apply_partner_status(
    db: Session,
    *,
    job_id: str,
    status: str,
    partner_job_id: str | None = None,
    bill_of_entry_no: str | None = None,
    shipping_bill_no: str | None = None,
    icegate_ref: str | None = None,
    note: str | None = None,
) -> CustomsJob:
    job = db.get(CustomsJob, job_id)
    if not job:
        raise LookupError("Customs job not found")
    st = status.strip().lower()
    if st not in CUSTOMS_JOB_STATUSES:
        raise ValueError(f"status must be one of {CUSTOMS_JOB_STATUSES}")
    job.status = st
    if partner_job_id is not None:
        job.partner_job_id = partner_job_id.strip() or job.partner_job_id
    if bill_of_entry_no is not None:
        job.bill_of_entry_no = bill_of_entry_no.strip() or None
    if shipping_bill_no is not None:
        job.shipping_bill_no = shipping_bill_no.strip() or None
    if icegate_ref is not None:
        job.icegate_ref = icegate_ref.strip() or None
    append_status_history(job, st, note=note)
    emit_webhook(
        db,
        job.tenant_id,
        "customs.job_status_changed",
        {
            "jobId": job.id,
            "tenantId": job.tenant_id,
            "status": job.status,
            "partnerJobId": job.partner_job_id,
            "billOfEntryNo": job.bill_of_entry_no,
            "shippingBillNo": job.shipping_bill_no,
            "icegateRef": job.icegate_ref,
        },
    )
    record_audit(
        db,
        action="customs.job_status_changed",
        resource_type="customs_job",
        resource_id=job.id,
        metadata={"status": st, "source": "partner_webhook"},
    )
    db.flush()
    return job


def list_jobs_page(db: Session, *, limit: int, offset: int = 0) -> dict[str, Any]:
    tid = _tid()
    total = db.scalar(
        select(func.count()).select_from(CustomsJob).where(CustomsJob.tenant_id == tid)
    ) or 0
    rows = db.scalars(
        select(CustomsJob)
        .where(CustomsJob.tenant_id == tid)
        .order_by(CustomsJob.created_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    settings = get_partner_settings(db)
    items = [job_to_api(r, settings) for r in rows]
    return {
        "items": items,
        "total": int(total),
        "limit": limit,
        "offset": offset,
        "hasMore": offset + len(items) < int(total),
        "nextCursor": None,
    }
