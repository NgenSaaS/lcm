"""Outbound webhook emit + Redis queue."""
from __future__ import annotations

import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.crud.ids import new_id
from app.models.api_product import Webhook, WebhookDelivery
from app.redis_cache import get_redis

_log = logging.getLogger(__name__)
QUEUE_KEY = "crm:webhook:queue"


def emit_webhook(db: Session, tenant_id: str, event: str, payload: dict[str, Any]) -> int:
    """Enqueue deliveries for matching webhooks. Returns count queued."""
    rows = db.scalars(
        select(Webhook).where(Webhook.tenant_id == tenant_id, Webhook.enabled.is_(True))
    ).all()
    n = 0
    for wh in rows:
        events = wh.events or []
        if events and event not in events and "*" not in events:
            continue
        delivery = WebhookDelivery(
            id=new_id(),
            tenant_id=tenant_id,
            webhook_id=wh.id,
            event=event,
            payload_json=payload,
            status="pending",
            attempts=0,
            next_retry_at=datetime.now(timezone.utc),
        )
        db.add(delivery)
        db.flush()
        try:
            get_redis().lpush(QUEUE_KEY, delivery.id)
        except Exception:
            _log.warning("webhook enqueue failed delivery=%s", delivery.id, exc_info=True)
        n += 1
    return n


def process_delivery(db: Session, delivery_id: str) -> None:
    import hashlib
    import hmac

    import httpx

    from app.services.secrets_crypto import decrypt_secret

    d = db.get(WebhookDelivery, delivery_id)
    if not d or d.status in ("delivered", "dead"):
        return
    wh = db.get(Webhook, d.webhook_id)
    if not wh or not wh.enabled:
        d.status = "dead"
        d.last_error = "webhook disabled"
        db.commit()
        return
    body = json.dumps({"event": d.event, "data": d.payload_json or {}}, default=str)
    secret = decrypt_secret(wh.secret_encrypted) or ""
    sig = hmac.new(secret.encode("utf-8"), body.encode("utf-8"), hashlib.sha256).hexdigest()
    d.attempts = int(d.attempts or 0) + 1
    try:
        with httpx.Client(timeout=15.0) as client:
            r = client.post(
                wh.url,
                content=body,
                headers={
                    "Content-Type": "application/json",
                    "X-LCM-Signature": sig,
                    "X-LCM-Event": d.event,
                },
            )
        if 200 <= r.status_code < 300:
            d.status = "delivered"
            d.delivered_at = datetime.now(timezone.utc)
            d.last_error = None
            db.commit()
            return
        d.last_error = f"HTTP {r.status_code}"
    except Exception as e:
        d.last_error = str(e)[:500]
    if d.attempts >= 8:
        d.status = "dead"
    else:
        d.status = "pending"
        d.next_retry_at = datetime.now(timezone.utc) + timedelta(seconds=min(3600, 2**d.attempts))
        try:
            get_redis().lpush(QUEUE_KEY, d.id)
        except Exception:
            pass
    db.commit()


def webhook_worker_loop(stop_event) -> None:
    import time

    from app.database import SessionLocal

    settings = get_settings()
    while not stop_event.is_set():
        try:
            item = get_redis().brpop(QUEUE_KEY, timeout=2)
            delivery_id = None
            if item:
                delivery_id = item[1] if isinstance(item, (list, tuple)) else item
                if isinstance(delivery_id, bytes):
                    delivery_id = delivery_id.decode()
            if delivery_id:
                with SessionLocal() as db:
                    process_delivery(db, str(delivery_id))
            else:
                time.sleep(max(0.5, float(getattr(settings, "bulk_import_worker_poll_seconds", 2.0))))
        except Exception:
            _log.warning("webhook worker tick failed", exc_info=True)
            time.sleep(2)
