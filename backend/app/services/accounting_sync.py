"""Accounting sync — settings, outbox enqueue, worker processing."""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.crud.ids import new_id
from app.models.accounting_sync import (
    AccountingRemoteId,
    AccountingSyncOutbox,
    AccountingSyncSettings,
)
from app.models.client import Client
from app.models.invoice import Invoice
from app.redis_cache import get_redis
from app.services.accounting_providers import PROVIDERS, SYNC_MODES, get_adapter
from app.services.secrets_crypto import decrypt_secret, encrypt_secret
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

_log = logging.getLogger(__name__)
QUEUE_KEY = "crm:accounting:queue"
MAX_ATTEMPTS = 8

SyncTrigger = Literal["issued", "paid", "manual"]


def get_settings_row(db: Session, tenant_id: str | None = None) -> AccountingSyncSettings:
    tid = tenant_id or get_current_tenant_id() or DEFAULT_TENANT_ID
    row = db.get(AccountingSyncSettings, tid)
    if row:
        return row
    row = AccountingSyncSettings(
        tenant_id=tid,
        provider="none",
        enabled=False,
        sync_mode="on_paid",
        account_mappings={
            "salesAccount": "Sales",
            "arAccount": "Accounts Receivable",
            "bankAccount": "Undeposited Funds",
        },
    )
    db.add(row)
    db.flush()
    return row


def settings_to_api(row: AccountingSyncSettings) -> dict[str, Any]:
    return {
        "provider": row.provider,
        "enabled": bool(row.enabled),
        "syncMode": row.sync_mode,
        "realmId": row.realm_id,
        "orgId": row.org_id,
        "dataCenter": row.data_center,
        "accessTokenConfigured": bool(row.access_token_encrypted),
        "refreshTokenConfigured": bool(row.refresh_token_encrypted),
        "accountMappings": row.account_mappings or {},
        "lastSyncAt": row.last_sync_at.isoformat() if row.last_sync_at else None,
        "lastSyncStatus": row.last_sync_status,
        "lastSyncError": row.last_sync_error,
        "blockSyncedEdits": bool(getattr(row, "block_synced_edits", True)),
        "updatedAt": row.updated_at.isoformat() if row.updated_at else None,
        "providers": list(PROVIDERS),
        "syncModes": list(SYNC_MODES),
    }


def update_settings(
    db: Session,
    *,
    provider: str | None = None,
    enabled: bool | None = None,
    sync_mode: str | None = None,
    realm_id: str | None = None,
    org_id: str | None = None,
    data_center: str | None = None,
    access_token: str | None = None,
    refresh_token: str | None = None,
    account_mappings: dict | None = None,
    clear_tokens: bool = False,
    block_synced_edits: bool | None = None,
) -> AccountingSyncSettings:
    row = get_settings_row(db)
    if provider is not None:
        p = provider.strip().lower()
        if p not in PROVIDERS:
            raise ValueError(f"Invalid provider; choose one of {PROVIDERS}")
        row.provider = p
    if enabled is not None:
        row.enabled = bool(enabled)
    if sync_mode is not None:
        sm = sync_mode.strip().lower()
        if sm not in SYNC_MODES:
            raise ValueError(f"Invalid syncMode; choose one of {SYNC_MODES}")
        row.sync_mode = sm
    if realm_id is not None:
        row.realm_id = realm_id.strip() or None
    if org_id is not None:
        row.org_id = org_id.strip() or None
    if data_center is not None:
        row.data_center = data_center.strip().lower() or None
    if clear_tokens:
        row.access_token_encrypted = None
        row.refresh_token_encrypted = None
    if access_token:
        row.access_token_encrypted = encrypt_secret(access_token)
    if refresh_token:
        row.refresh_token_encrypted = encrypt_secret(refresh_token)
    if account_mappings is not None:
        row.account_mappings = account_mappings
    if block_synced_edits is not None:
        row.block_synced_edits = bool(block_synced_edits)
    # Validate required Tally ledger keys when that provider is active
    effective_provider = row.provider
    if effective_provider == "tally_prime":
        from app.services.accounting_providers.tally_prime import validate_tally_mappings

        maps = dict(row.account_mappings or {})
        if not str(maps.get("salesAccount") or "").strip():
            maps["salesAccount"] = "Sales"
            row.account_mappings = maps
        validate_tally_mappings(row.account_mappings or {})
    row.updated_at = datetime.now(timezone.utc)
    db.flush()
    return row


def touch_last_sync(
    db: Session, tenant_id: str, *, status: str, error: str | None = None
) -> None:
    row = get_settings_row(db, tenant_id)
    row.last_sync_at = datetime.now(timezone.utc)
    row.last_sync_status = status
    row.last_sync_error = (error or "")[:2000] or None
    db.flush()


def adapter_for_settings(
    row: AccountingSyncSettings,
    db: Session | None = None,
    *,
    idempotency_key: str | None = None,
):
    def _persist(access: str, refresh: str) -> None:
        if db is None:
            return
        row.access_token_encrypted = encrypt_secret(access)
        if refresh:
            row.refresh_token_encrypted = encrypt_secret(refresh)
        db.flush()

    return get_adapter(
        row.provider,
        access_token=decrypt_secret(row.access_token_encrypted),
        refresh_token=decrypt_secret(row.refresh_token_encrypted),
        realm_id=row.realm_id,
        org_id=row.org_id,
        data_center=row.data_center,
        mappings=row.account_mappings or {},
        on_tokens_refreshed=_persist if db is not None else None,
        idempotency_key=idempotency_key,
    )


def _should_enqueue(row: AccountingSyncSettings, trigger: SyncTrigger) -> bool:
    if not row.enabled or row.provider in ("none", ""):
        return False
    mode = (row.sync_mode or "on_paid").lower()
    if trigger == "manual":
        return True
    if mode == "manual":
        return False
    if mode == "on_paid":
        return trigger == "paid"
    if mode == "on_issued":
        return trigger in ("issued", "paid")
    return False


def invoice_payload(db: Session, inv: Invoice, *, extra: dict | None = None) -> dict[str, Any]:
    client = db.get(Client, inv.client_id) if inv.client_id else None
    tax = 0.0
    lines = []
    for item in inv.items or []:
        line_tax = float(item.price or 0) * float(item.quantity or 0) * (
            float(item.tax_percent or 0) / 100.0
        )
        tax += line_tax
        lines.append(
            {
                "description": getattr(item, "name", None) or getattr(item, "description", None),
                "quantity": float(item.quantity or 0),
                "price": float(item.price or 0),
                "taxPercent": float(item.tax_percent or 0),
            }
        )
    created = inv.created_at
    date = created.date().isoformat() if isinstance(created, datetime) else str(created or "")[:10]
    payload = {
        "id": inv.id,
        "invoiceId": inv.invoice_id or inv.id,
        "clientId": inv.client_id,
        "clientName": (client.client_name if client else None),
        "companyName": (client.company_name if client else None),
        "gstTaxId": (client.gst_tax_id if client else None),
        "date": date,
        "currency": inv.currency_code or "INR",
        "totalAmount": float(inv.total_amount or 0),
        "paidAmount": float(inv.paid_amount or 0),
        "dueAmount": float(inv.due_amount or 0),
        "paymentStatus": inv.payment_status_code,
        "tax": round(tax, 2),
        "lines": lines,
    }
    if extra:
        payload.update(extra)
    return payload


def enqueue_sync(
    db: Session,
    tenant_id: str,
    event: str,
    entity_type: str,
    entity_id: str,
    payload: dict[str, Any],
    *,
    idempotency_suffix: str = "v1",
) -> AccountingSyncOutbox | None:
    row = get_settings_row(db, tenant_id)
    if not row.enabled or row.provider in ("none", ""):
        return None
    key = f"{tenant_id}:{entity_type}:{entity_id}:{event}:{idempotency_suffix}"
    existing = db.scalars(
        select(AccountingSyncOutbox).where(
            AccountingSyncOutbox.tenant_id == tenant_id,
            AccountingSyncOutbox.idempotency_key == key,
        )
    ).first()
    if existing and existing.status in ("pending", "processing", "delivered"):
        return existing
    job = AccountingSyncOutbox(
        id=new_id(),
        tenant_id=tenant_id,
        event=event,
        entity_type=entity_type,
        entity_id=entity_id,
        idempotency_key=key,
        payload_json=payload,
        status="pending",
        attempts=0,
        provider=row.provider,
        next_retry_at=datetime.now(timezone.utc),
    )
    db.add(job)
    db.flush()
    try:
        get_redis().lpush(QUEUE_KEY, job.id)
    except Exception:
        _log.warning("accounting enqueue redis failed job=%s", job.id, exc_info=True)
    return job


def maybe_enqueue_invoice(
    db: Session,
    inv: Invoice,
    *,
    trigger: SyncTrigger,
    extra: dict | None = None,
) -> AccountingSyncOutbox | None:
    tid = inv.tenant_id or get_current_tenant_id() or DEFAULT_TENANT_ID
    row = get_settings_row(db, tid)
    if not _should_enqueue(row, trigger):
        return None
    if trigger == "paid":
        event = "payment.create"
    elif trigger == "issued":
        event = "invoice.create"
    else:
        event = "invoice.create"
    # Ensure items loaded
    if inv.items is None:
        inv = db.scalars(
            select(Invoice).options(selectinload(Invoice.items)).where(Invoice.id == inv.id)
        ).first() or inv
    payload = invoice_payload(db, inv, extra=extra)
    suffix = "v1"
    if trigger == "paid" and extra:
        intent_id = extra.get("paymentIntentId") or extra.get("payment_intent_id")
        if intent_id:
            suffix = str(intent_id)
            payload["paymentIntentId"] = str(intent_id)
    return enqueue_sync(db, tid, event, "invoice", inv.id, payload, idempotency_suffix=suffix)


def get_remote_id(
    db: Session, tenant_id: str, provider: str, entity_type: str, local_id: str
) -> AccountingRemoteId | None:
    return db.scalars(
        select(AccountingRemoteId).where(
            AccountingRemoteId.tenant_id == tenant_id,
            AccountingRemoteId.provider == provider,
            AccountingRemoteId.entity_type == entity_type,
            AccountingRemoteId.local_id == local_id,
        )
    ).first()


def upsert_remote_id(
    db: Session,
    *,
    tenant_id: str,
    provider: str,
    entity_type: str,
    local_id: str,
    remote_id: str,
    meta: dict | None = None,
) -> AccountingRemoteId:
    row = get_remote_id(db, tenant_id, provider, entity_type, local_id)
    if row:
        row.remote_id = remote_id
        row.remote_meta = meta
        row.updated_at = datetime.now(timezone.utc)
        db.flush()
        return row
    row = AccountingRemoteId(
        id=new_id(),
        tenant_id=tenant_id,
        provider=provider,
        entity_type=entity_type,
        local_id=local_id,
        remote_id=remote_id,
        remote_meta=meta,
    )
    db.add(row)
    db.flush()
    return row


def process_outbox_job(db: Session, job_id: str) -> None:
    from app.tenant_context import clear_tenant_context, set_tenant_context

    job = db.get(AccountingSyncOutbox, job_id)
    if not job or job.status in ("delivered", "dead"):
        return
    set_tenant_context(tenant_id=job.tenant_id)
    try:
        settings = get_settings_row(db, job.tenant_id)
        if not settings.enabled or settings.provider in ("none", ""):
            job.status = "dead"
            job.last_error = "accounting sync disabled"
            db.commit()
            return
        adapter = adapter_for_settings(
            settings, db=db, idempotency_key=job.idempotency_key
        )
        job.status = "processing"
        job.attempts = int(job.attempts or 0) + 1
        job.provider = settings.provider
        db.flush()

        payload = dict(job.payload_json or {})
        if job.event in ("invoice.create", "invoice.update"):
            client_id = payload.get("clientId")
            if client_id:
                prev = get_remote_id(db, job.tenant_id, settings.provider, "customer", str(client_id))
                cust_payload = {
                    "id": client_id,
                    "clientName": payload.get("clientName"),
                    "companyName": payload.get("companyName"),
                    "gstTaxId": payload.get("gstTaxId"),
                }
                cres = adapter.upsert_customer(cust_payload, remote_id=prev.remote_id if prev else None)
                upsert_remote_id(
                    db,
                    tenant_id=job.tenant_id,
                    provider=settings.provider,
                    entity_type="customer",
                    local_id=str(client_id),
                    remote_id=cres.remote_id,
                    meta=cres.meta,
                )
                payload["remoteCustomerId"] = cres.remote_id
            prev_inv = get_remote_id(
                db, job.tenant_id, settings.provider, "invoice", job.entity_id
            )
            res = adapter.upsert_invoice(
                payload, remote_id=prev_inv.remote_id if prev_inv else None
            )
            upsert_remote_id(
                db,
                tenant_id=job.tenant_id,
                provider=settings.provider,
                entity_type="invoice",
                local_id=job.entity_id,
                remote_id=res.remote_id,
                meta={k: v for k, v in (res.meta or {}).items() if k != "xml"},
            )
            # Persist XML separately for Tally without bloating remote_meta logs
            if res.meta and res.meta.get("xml"):
                upsert_remote_id(
                    db,
                    tenant_id=job.tenant_id,
                    provider=settings.provider,
                    entity_type="invoice_xml",
                    local_id=job.entity_id,
                    remote_id=res.remote_id,
                    meta={"xml": res.meta["xml"]},
                )
            job.remote_id = res.remote_id
        elif job.event == "payment.create":
            payment_local_id = str(
                payload.get("paymentIntentId") or payload.get("payment_intent_id") or job.entity_id
            )
            prev_pay = get_remote_id(
                db, job.tenant_id, settings.provider, "payment", payment_local_id
            )
            cust = None
            if payload.get("clientId"):
                cust = get_remote_id(
                    db, job.tenant_id, settings.provider, "customer", str(payload["clientId"])
                )
            prev_inv = get_remote_id(
                db, job.tenant_id, settings.provider, "invoice", job.entity_id
            )
            if not prev_inv and settings.provider not in ("fake", "tally_prime"):
                if cust:
                    payload["remoteCustomerId"] = cust.remote_id
                else:
                    client_id = payload.get("clientId")
                    if client_id:
                        cres = adapter.upsert_customer(
                            {
                                "id": client_id,
                                "clientName": payload.get("clientName"),
                                "companyName": payload.get("companyName"),
                                "gstTaxId": payload.get("gstTaxId"),
                            },
                            remote_id=None,
                        )
                        upsert_remote_id(
                            db,
                            tenant_id=job.tenant_id,
                            provider=settings.provider,
                            entity_type="customer",
                            local_id=str(client_id),
                            remote_id=cres.remote_id,
                            meta=cres.meta,
                        )
                        payload["remoteCustomerId"] = cres.remote_id
                ires = adapter.upsert_invoice(payload, remote_id=None)
                upsert_remote_id(
                    db,
                    tenant_id=job.tenant_id,
                    provider=settings.provider,
                    entity_type="invoice",
                    local_id=job.entity_id,
                    remote_id=ires.remote_id,
                    meta={k: v for k, v in (ires.meta or {}).items() if k != "xml"},
                )
                prev_inv = get_remote_id(
                    db, job.tenant_id, settings.provider, "invoice", job.entity_id
                )
            if cust:
                payload["remoteCustomerId"] = cust.remote_id
            if prev_inv:
                payload["remoteInvoiceId"] = prev_inv.remote_id
            res = adapter.record_payment(
                payload, remote_id=prev_pay.remote_id if prev_pay else None
            )
            upsert_remote_id(
                db,
                tenant_id=job.tenant_id,
                provider=settings.provider,
                entity_type="payment",
                local_id=payment_local_id,
                remote_id=res.remote_id,
                meta=res.meta,
            )
            job.remote_id = res.remote_id
        else:
            raise ValueError(f"Unsupported accounting event: {job.event}")

        job.status = "delivered"
        job.last_error = None
        job.updated_at = datetime.now(timezone.utc)
        touch_last_sync(db, job.tenant_id, status="ok")
        db.commit()
    except Exception as exc:
        _log.warning("accounting job failed id=%s", job_id, exc_info=True)
        job = db.get(AccountingSyncOutbox, job_id)
        if not job:
            return
        job.last_error = str(exc)[:2000]
        job.updated_at = datetime.now(timezone.utc)
        try:
            from app.services.audit import record_audit

            record_audit(
                db,
                action="accounting.sync_failed",
                tenant_id=job.tenant_id,
                resource_type="accounting_sync_outbox",
                resource_id=job.id,
                metadata={"event": job.event, "error": str(exc)[:500]},
            )
        except Exception:
            pass
        if int(job.attempts or 0) >= MAX_ATTEMPTS:
            job.status = "dead"
            touch_last_sync(db, job.tenant_id, status="dead", error=str(exc))
        else:
            job.status = "pending"
            delay = min(3600, 2 ** int(job.attempts or 1))
            # Honour Retry-After-style hints from Xero rate limits when present
            err_l = str(exc).lower()
            if "retry-after=" in err_l:
                try:
                    after = int(str(exc).split("Retry-After=", 1)[1].split(")", 1)[0].split(":", 1)[0])
                    delay = max(delay, min(3600, after))
                except Exception:
                    pass
            job.next_retry_at = datetime.now(timezone.utc) + timedelta(seconds=delay)
            touch_last_sync(db, job.tenant_id, status="retry", error=str(exc))
            try:
                get_redis().lpush(QUEUE_KEY, job.id)
            except Exception:
                pass
        db.commit()
    finally:
        clear_tenant_context()


def list_outbox(
    db: Session, *, limit: int = 50, status: str | None = None
) -> list[dict[str, Any]]:
    tid = get_current_tenant_id() or DEFAULT_TENANT_ID
    q = select(AccountingSyncOutbox).where(AccountingSyncOutbox.tenant_id == tid)
    if status:
        q = q.where(AccountingSyncOutbox.status == status.strip().lower())
    rows = db.scalars(q.order_by(AccountingSyncOutbox.created_at.desc()).limit(limit)).all()
    return [
        {
            "id": r.id,
            "event": r.event,
            "entityType": r.entity_type,
            "entityId": r.entity_id,
            "status": r.status,
            "attempts": r.attempts,
            "lastError": r.last_error,
            "provider": r.provider,
            "remoteId": r.remote_id,
            "createdAt": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


def retry_outbox_job(db: Session, job_id: str) -> AccountingSyncOutbox | None:
    tid = get_current_tenant_id() or DEFAULT_TENANT_ID
    job = db.get(AccountingSyncOutbox, job_id)
    if not job or job.tenant_id != tid:
        return None
    job.status = "pending"
    job.next_retry_at = datetime.now(timezone.utc)
    job.last_error = None
    db.flush()
    try:
        get_redis().lpush(QUEUE_KEY, job.id)
    except Exception:
        _log.warning("accounting retry enqueue failed job=%s", job.id, exc_info=True)
    return job


def claim_pending_jobs(
    db: Session, *, provider: str, limit: int = 20
) -> list[AccountingSyncOutbox]:
    """Agent claim: pending jobs for a provider (Tally Sync Agent)."""
    tid = get_current_tenant_id() or DEFAULT_TENANT_ID
    rows = db.scalars(
        select(AccountingSyncOutbox)
        .where(
            AccountingSyncOutbox.tenant_id == tid,
            AccountingSyncOutbox.provider == provider,
            AccountingSyncOutbox.status == "pending",
        )
        .order_by(AccountingSyncOutbox.created_at.asc())
        .limit(limit)
    ).all()
    for r in rows:
        r.status = "processing"
        r.attempts = int(r.attempts or 0) + 1
    db.flush()
    return list(rows)


def ack_job(
    db: Session,
    job_id: str,
    *,
    remote_id: str,
    meta: dict | None = None,
    error: str | None = None,
) -> AccountingSyncOutbox | None:
    tid = get_current_tenant_id() or DEFAULT_TENANT_ID
    job = db.get(AccountingSyncOutbox, job_id)
    if not job or job.tenant_id != tid:
        return None
    if error:
        job.status = "dead" if int(job.attempts or 0) >= MAX_ATTEMPTS else "pending"
        job.last_error = error[:2000]
        touch_last_sync(db, tid, status="error", error=error)
    else:
        job.status = "delivered"
        job.remote_id = remote_id
        job.last_error = None
        upsert_remote_id(
            db,
            tenant_id=tid,
            provider=job.provider or "tally_prime",
            entity_type=job.entity_type,
            local_id=job.entity_id,
            remote_id=remote_id,
            meta=meta,
        )
        touch_last_sync(db, tid, status="ok")
    db.flush()
    return job


def invoice_is_synced(db: Session, invoice_id: str) -> bool:
    tid = get_current_tenant_id() or DEFAULT_TENANT_ID
    row = get_settings_row(db, tid)
    if not row.enabled or row.provider in ("none", ""):
        return False
    return (
        get_remote_id(db, tid, row.provider, "invoice", invoice_id) is not None
    )


def accounting_worker_loop(stop_event) -> None:
    import time

    from app.config import get_settings
    from app.database import SessionLocal

    settings = get_settings()
    while not stop_event.is_set():
        try:
            item = get_redis().brpop(QUEUE_KEY, timeout=2)
            job_id = None
            if item:
                job_id = item[1] if isinstance(item, (list, tuple)) else item
                if isinstance(job_id, bytes):
                    job_id = job_id.decode()
            if job_id:
                with SessionLocal() as db:
                    process_outbox_job(db, str(job_id))
            else:
                time.sleep(max(0.5, float(getattr(settings, "bulk_import_worker_poll_seconds", 2.0))))
        except Exception:
            _log.warning("accounting worker tick failed", exc_info=True)
            time.sleep(2)


def verify_xero_webhook_signature(body: bytes, signature: str | None, key: str) -> bool:
    import base64
    import hashlib
    import hmac

    if not key or not signature:
        return False
    digest = hmac.new(key.encode("utf-8"), body, hashlib.sha256).digest()
    expected = base64.b64encode(digest).decode("ascii")
    return hmac.compare_digest(expected, signature.strip())


def apply_xero_webhook(db: Session, event: dict[str, Any]) -> dict[str, Any]:
    """Status-only enrichment from Xero webhooks (never overwrite line amounts)."""
    from app.tenant_context import apply_rls_session, set_tenant_context

    # Intent-to-receive handshake: empty or no events
    events = event.get("events") or []
    if not events and event.get("intentToReceive") is not None:
        return {"ok": True, "intent": True}
    if not events:
        return {"ok": True, "processed": 0}

    processed = 0
    for ev in events:
        if not isinstance(ev, dict):
            continue
        xero_tenant = str(ev.get("tenantId") or ev.get("tenant_id") or "").strip()
        resource_id = str(ev.get("resourceId") or ev.get("resource_id") or "").strip()
        etype = str(ev.get("eventType") or ev.get("eventCategory") or "").upper()
        if not xero_tenant or not resource_id:
            continue

        set_tenant_context(platform=True)
        apply_rls_session(db, platform=True)
        settings_row = db.scalars(
            select(AccountingSyncSettings).where(
                AccountingSyncSettings.provider == "xero",
                AccountingSyncSettings.org_id == xero_tenant,
            )
        ).first()
        if not settings_row:
            continue

        set_tenant_context(tenant_id=settings_row.tenant_id)
        apply_rls_session(db, settings_row.tenant_id)

        # Map remote invoice → local invoice
        remote = db.scalars(
            select(AccountingRemoteId).where(
                AccountingRemoteId.tenant_id == settings_row.tenant_id,
                AccountingRemoteId.provider == "xero",
                AccountingRemoteId.entity_type == "invoice",
                AccountingRemoteId.remote_id == resource_id,
            )
        ).first()
        if not remote:
            processed += 1
            continue
        inv = db.get(Invoice, remote.local_id)
        if not inv:
            continue

        # Status enrichment only — paid / void hints from event category
        if "PAYMENT" in etype or "PAID" in etype or etype.endswith(".UPDATE"):
            if (inv.payment_status_code or "").lower() != "paid":
                inv.payment_status_code = "paid"
                total = float(inv.total_amount or 0)
                if float(inv.paid_amount or 0) < total:
                    inv.paid_amount = total
                    inv.due_amount = 0
        elif "VOID" in etype or "DELETED" in etype:
            # Note only — do not wipe CRM amounts
            touch_last_sync(
                db,
                settings_row.tenant_id,
                status="webhook",
                error=f"Xero {etype} for invoice {inv.invoice_id or inv.id}",
            )
        processed += 1

    db.commit()
    return {"ok": True, "processed": processed}
