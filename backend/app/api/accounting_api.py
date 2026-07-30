"""Accounting sync API — settings, OAuth, outbox, Tally XML, agent ACK."""
from __future__ import annotations

import io
import json
import logging
import zipfile
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.config import get_settings
from app.deps import StaffUser, get_db, require_module
from app.models.invoice import Invoice
from app.services import accounting_oauth as oauth
from app.services import accounting_sync as acct
from app.services.accounting_providers.tally_prime import build_sales_voucher_xml
from app.services.audit import record_audit
from app.tenant_context import get_current_tenant_id, DEFAULT_TENANT_ID

_log = logging.getLogger(__name__)

router = APIRouter(
    prefix="/integrations/accounting",
    tags=["accounting"],
    dependencies=[Depends(require_module("accounting_sync"))],
)

# OAuth browser redirects — no module gate (state signature + token exchange)
oauth_callback_router = APIRouter(
    prefix="/integrations/accounting",
    tags=["accounting-oauth"],
)


class AccountingSettingsWrite(BaseModel):
    provider: str | None = None
    enabled: bool | None = None
    syncMode: str | None = None
    realmId: str | None = None
    orgId: str | None = None
    dataCenter: str | None = None
    accessToken: str | None = None
    refreshToken: str | None = None
    accountMappings: dict[str, Any] | None = None
    clearTokens: bool = False
    blockSyncedEdits: bool | None = None


class AgentAckBody(BaseModel):
    remoteId: str | None = None
    meta: dict[str, Any] | None = None
    error: str | None = None


@router.get("/settings")
def get_settings(_user: StaffUser, db: Session = Depends(get_db)):
    return acct.settings_to_api(acct.get_settings_row(db))


@router.put("/settings")
def put_settings(body: AccountingSettingsWrite, _user: StaffUser, db: Session = Depends(get_db)):
    try:
        row = acct.update_settings(
            db,
            provider=body.provider,
            enabled=body.enabled,
            sync_mode=body.syncMode,
            realm_id=body.realmId,
            org_id=body.orgId,
            data_center=body.dataCenter,
            access_token=body.accessToken,
            refresh_token=body.refreshToken,
            account_mappings=body.accountMappings,
            clear_tokens=body.clearTokens,
            block_synced_edits=body.blockSyncedEdits,
        )
        record_audit(
            db,
            action="accounting.settings_updated",
            resource_type="accounting_sync",
            resource_id=row.tenant_id,
            metadata={"provider": row.provider, "enabled": row.enabled},
        )
        db.commit()
        return acct.settings_to_api(row)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/health")
def health(_user: StaffUser, db: Session = Depends(get_db)):
    row = acct.get_settings_row(db)
    if row.provider in ("none", ""):
        return {"ok": False, "detail": "No provider configured"}
    try:
        adapter = acct.adapter_for_settings(row, db=db)
        return adapter.healthcheck()
    except Exception as exc:
        return {"ok": False, "detail": str(exc)}


@router.get("/outbox")
def outbox_list(
    _user: StaffUser,
    db: Session = Depends(get_db),
    limit: int = 50,
    status: str | None = None,
):
    return {"items": acct.list_outbox(db, limit=min(200, max(1, limit)), status=status)}


@router.post("/outbox/{job_id}/retry")
def outbox_retry(job_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    job = acct.retry_outbox_job(db, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Outbox job not found")
    db.commit()
    return {"id": job.id, "status": job.status}


@router.post("/sync/invoices/{invoice_id}")
def sync_invoice_manual(invoice_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    inv = db.scalars(
        select(Invoice).options(selectinload(Invoice.items)).where(Invoice.id == invoice_id)
    ).first()
    if not inv:
        inv = db.scalars(
            select(Invoice)
            .options(selectinload(Invoice.items))
            .where(Invoice.invoice_id == invoice_id)
        ).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Invoice not found")
    job = acct.maybe_enqueue_invoice(db, inv, trigger="manual")
    if not job:
        row = acct.get_settings_row(db)
        if not row.enabled or row.provider in ("none", ""):
            raise HTTPException(status_code=400, detail="Enable accounting sync and choose a provider")
        payload = acct.invoice_payload(db, inv)
        job = acct.enqueue_sync(
            db,
            inv.tenant_id,
            "invoice.create",
            "invoice",
            inv.id,
            payload,
            idempotency_suffix="manual",
        )
    db.commit()
    return {"queued": bool(job), "jobId": job.id if job else None, "status": job.status if job else None}


@router.get("/oauth/quickbooks/start")
def qbo_oauth_start(_user: StaffUser, db: Session = Depends(get_db)):
    tid = get_current_tenant_id() or DEFAULT_TENANT_ID
    try:
        data = oauth.quickbooks_authorize_url(tid)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return data


@router.get("/oauth/zoho/start")
def zoho_oauth_start(
    _user: StaffUser,
    db: Session = Depends(get_db),
    dataCenter: str = Query("in"),
):
    tid = get_current_tenant_id() or DEFAULT_TENANT_ID
    try:
        data = oauth.zoho_authorize_url(tid, dataCenter)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    acct.update_settings(db, data_center=dataCenter)
    db.commit()
    return data


@router.get("/oauth/xero/start")
def xero_oauth_start(_user: StaffUser, _db: Session = Depends(get_db)):
    tid = get_current_tenant_id() or DEFAULT_TENANT_ID
    try:
        return oauth.xero_authorize_url(tid)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@oauth_callback_router.get("/oauth/quickbooks/callback")
def qbo_oauth_callback(
    db: Session = Depends(get_db),
    code: str | None = None,
    state: str | None = None,
    realmId: str | None = None,
    error: str | None = None,
):
    if error:
        raise HTTPException(status_code=400, detail=error)
    if not code or not state:
        raise HTTPException(status_code=400, detail="Missing code/state")
    try:
        tenant_id, provider, _ = oauth.parse_state(state)
        if provider != "quickbooks":
            raise ValueError("State provider mismatch")
        tokens = oauth.quickbooks_exchange_code(code)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    from app.tenant_context import clear_tenant_context, set_tenant_context

    set_tenant_context(tenant_id=tenant_id)
    try:
        acct.update_settings(
            db,
            provider="quickbooks",
            enabled=True,
            realm_id=realmId,
            access_token=tokens.get("access_token"),
            refresh_token=tokens.get("refresh_token"),
        )
        record_audit(
            db,
            action="accounting.oauth_connected",
            tenant_id=tenant_id,
            resource_type="accounting_sync",
            resource_id=tenant_id,
            metadata={"provider": "quickbooks", "realmId": realmId},
        )
        db.commit()
    finally:
        clear_tenant_context()
    return RedirectResponse(url="/accounting/settings?connected=quickbooks", status_code=302)


@oauth_callback_router.get("/oauth/zoho/callback")
def zoho_oauth_callback(
    db: Session = Depends(get_db),
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
):
    if error:
        raise HTTPException(status_code=400, detail=error)
    if not code or not state:
        raise HTTPException(status_code=400, detail="Missing code/state")
    try:
        tenant_id, provider, _ = oauth.parse_state(state)
        if not provider.startswith("zoho_books"):
            raise ValueError("State provider mismatch")
        dc = "in"
        if "__" in provider:
            dc = provider.split("__", 1)[1]
        tokens = oauth.zoho_exchange_code(code, dc)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    from app.tenant_context import clear_tenant_context, set_tenant_context

    set_tenant_context(tenant_id=tenant_id)
    try:
        acct.update_settings(
            db,
            provider="zoho_books",
            enabled=True,
            data_center=dc,
            access_token=tokens.get("access_token"),
            refresh_token=tokens.get("refresh_token"),
        )
        record_audit(
            db,
            action="accounting.oauth_connected",
            tenant_id=tenant_id,
            resource_type="accounting_sync",
            resource_id=tenant_id,
            metadata={"provider": "zoho_books", "dataCenter": dc},
        )
        db.commit()
    finally:
        clear_tenant_context()
    return RedirectResponse(url="/accounting/settings?connected=zoho_books", status_code=302)


@oauth_callback_router.get("/oauth/xero/callback")
def xero_oauth_callback(
    db: Session = Depends(get_db),
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
):
    if error:
        raise HTTPException(status_code=400, detail=error)
    if not code or not state:
        raise HTTPException(status_code=400, detail="Missing code/state")
    try:
        tenant_id, provider, _ = oauth.parse_state(state)
        if provider != "xero":
            raise ValueError("State provider mismatch")
        tokens = oauth.xero_exchange_code(code)
        access = tokens.get("access_token")
        xero_tenant = oauth.xero_fetch_tenant_id(access or "")
        if not xero_tenant:
            raise ValueError("No Xero organisation connection found — authorize an org")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    from app.tenant_context import clear_tenant_context, set_tenant_context

    set_tenant_context(tenant_id=tenant_id)
    try:
        acct.update_settings(
            db,
            provider="xero",
            enabled=True,
            org_id=xero_tenant,
            access_token=access,
            refresh_token=tokens.get("refresh_token"),
        )
        record_audit(
            db,
            action="accounting.oauth_connected",
            tenant_id=tenant_id,
            resource_type="accounting_sync",
            resource_id=tenant_id,
            metadata={"provider": "xero", "orgId": xero_tenant},
        )
        db.commit()
    finally:
        clear_tenant_context()
    return RedirectResponse(url="/accounting/settings?connected=xero", status_code=302)


@router.post("/oauth/quickbooks/disconnect")
def qbo_disconnect(_user: StaffUser, db: Session = Depends(get_db)):
    row = acct.update_settings(db, clear_tokens=True)
    record_audit(
        db,
        action="accounting.oauth_disconnected",
        resource_type="accounting_sync",
        resource_id=row.tenant_id,
        metadata={"provider": "quickbooks"},
    )
    db.commit()
    return acct.settings_to_api(row)


@router.post("/oauth/zoho/disconnect")
def zoho_disconnect(_user: StaffUser, db: Session = Depends(get_db)):
    row = acct.update_settings(db, clear_tokens=True)
    record_audit(
        db,
        action="accounting.oauth_disconnected",
        resource_type="accounting_sync",
        resource_id=row.tenant_id,
        metadata={"provider": "zoho_books"},
    )
    db.commit()
    return acct.settings_to_api(row)


@router.post("/oauth/xero/disconnect")
def xero_disconnect(_user: StaffUser, db: Session = Depends(get_db)):
    row = acct.get_settings_row(db)
    try:
        adapter = acct.adapter_for_settings(row, db=db)
        if hasattr(adapter, "revoke_tokens"):
            adapter.revoke_tokens()
    except Exception:
        pass
    row = acct.update_settings(db, clear_tokens=True, provider="none", enabled=False)
    record_audit(
        db,
        action="accounting.oauth_disconnected",
        resource_type="accounting_sync",
        resource_id=row.tenant_id,
        metadata={"provider": "xero"},
    )
    db.commit()
    return acct.settings_to_api(row)


@router.get("/tally/invoices/{invoice_id}.xml")
def tally_invoice_xml(invoice_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    inv = _load_invoice(db, invoice_id)
    row = acct.get_settings_row(db)
    payload = acct.invoice_payload(db, inv)
    xml = build_sales_voucher_xml(
        payload, mappings=row.account_mappings or {}, template_version="prime_v1"
    )
    return Response(
        content=xml,
        media_type="application/xml",
        headers={
            "Content-Disposition": f'attachment; filename="tally-{inv.invoice_id or inv.id}.xml"'
        },
    )


@router.get("/tally/export.zip")
def tally_bulk_export(
    _user: StaffUser,
    db: Session = Depends(get_db),
    date_from: str | None = None,
    date_to: str | None = None,
):
    tid = get_current_tenant_id() or DEFAULT_TENANT_ID
    q = select(Invoice).options(selectinload(Invoice.items)).where(Invoice.tenant_id == tid)
    rows = db.scalars(q.order_by(Invoice.created_at.asc())).all()
    row_settings = acct.get_settings_row(db)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for inv in rows:
            created = inv.created_at
            d = created.date().isoformat() if isinstance(created, datetime) else str(created or "")[:10]
            if date_from and d < date_from:
                continue
            if date_to and d > date_to:
                continue
            payload = acct.invoice_payload(db, inv)
            xml = build_sales_voucher_xml(
                payload, mappings=row_settings.account_mappings or {}, template_version="prime_v1"
            )
            name = f"{inv.invoice_id or inv.id}.xml".replace("/", "_")
            zf.writestr(name, xml)
    return Response(
        content=buf.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="tally-export.zip"'},
    )


@router.get("/agent/jobs")
def agent_claim_jobs(
    _user: StaffUser,
    db: Session = Depends(get_db),
    limit: int = 20,
):
    """Tally Sync Agent: claim pending tally_prime outbox jobs."""
    jobs = acct.claim_pending_jobs(db, provider="tally_prime", limit=min(50, max(1, limit)))
    db.commit()
    out = []
    for j in jobs:
        xml = None
        if j.payload_json:
            xml = build_sales_voucher_xml(
                j.payload_json,
                mappings=acct.get_settings_row(db).account_mappings or {},
                template_version="prime_v1",
            )
        out.append(
            {
                "id": j.id,
                "event": j.event,
                "entityId": j.entity_id,
                "payload": j.payload_json,
                "xml": xml,
            }
        )
    return {"items": out}


@router.post("/agent/jobs/{job_id}/ack")
def agent_ack(job_id: str, body: AgentAckBody, _user: StaffUser, db: Session = Depends(get_db)):
    job = acct.ack_job(
        db,
        job_id,
        remote_id=body.remoteId or "",
        meta=body.meta,
        error=body.error,
    )
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    db.commit()
    return {"id": job.id, "status": job.status, "remoteId": job.remote_id}


def _load_invoice(db: Session, invoice_id: str) -> Invoice:
    inv = db.scalars(
        select(Invoice).options(selectinload(Invoice.items)).where(Invoice.id == invoice_id)
    ).first()
    if not inv:
        inv = db.scalars(
            select(Invoice)
            .options(selectinload(Invoice.items))
            .where(Invoice.invoice_id == invoice_id)
        ).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Invoice not found")
    return inv


@oauth_callback_router.post("/webhooks/xero")
async def xero_webhook(request: Request, db: Session = Depends(get_db)):
    """Inbound Xero webhooks (CSRF-exempt) — status enrichment only."""
    body = await request.body()
    settings = get_settings()
    key = (settings.xero_webhook_key or "").strip()
    is_prod = (settings.environment or "").lower() == "production"
    sig = request.headers.get("x-xero-signature") or request.headers.get("X-Xero-Signature")
    if key or is_prod:
        if not key:
            raise HTTPException(status_code=503, detail="XERO_WEBHOOK_KEY not configured")
        if not acct.verify_xero_webhook_signature(body, sig, key):
            raise HTTPException(status_code=401, detail="Invalid Xero signature")

    try:
        event = json.loads(body.decode("utf-8") or "{}")
    except json.JSONDecodeError as e:
        raise HTTPException(status_code=400, detail="Invalid JSON") from e

    # Intent-to-receive: Xero may POST with empty events during app certification
    if not (event.get("events") or []) and not event.get("resourceId"):
        return {"ok": True, "intent": True}

    try:
        result = acct.apply_xero_webhook(db, event)
    except Exception as exc:
        _log.warning("xero webhook apply failed: %s", exc, exc_info=True)
        raise HTTPException(status_code=500, detail="Webhook apply failed") from exc
    return result
