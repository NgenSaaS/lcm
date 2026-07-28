"""In-process fake adapter for tests and local dry-runs."""
from __future__ import annotations

import hashlib
from typing import Any

from app.services.accounting_providers.base import SyncResult


class FakeAccountingAdapter:
    provider = "fake"

    def healthcheck(self) -> dict[str, Any]:
        return {"ok": True, "provider": self.provider}

    def _rid(self, kind: str, local: str) -> str:
        dig = hashlib.sha256(f"{kind}:{local}".encode()).hexdigest()[:16]
        return f"fake_{kind}_{dig}"

    def upsert_customer(self, payload: dict[str, Any], *, remote_id: str | None) -> SyncResult:
        local = str(payload.get("id") or payload.get("clientId") or "unknown")
        return SyncResult(remote_id=remote_id or self._rid("customer", local), meta={"dryRun": True})

    def upsert_invoice(self, payload: dict[str, Any], *, remote_id: str | None) -> SyncResult:
        local = str(payload.get("id") or payload.get("invoiceId") or "unknown")
        return SyncResult(remote_id=remote_id or self._rid("invoice", local), meta={"dryRun": True})

    def record_payment(self, payload: dict[str, Any], *, remote_id: str | None) -> SyncResult:
        local = str(payload.get("id") or payload.get("invoiceId") or "unknown")
        return SyncResult(remote_id=remote_id or self._rid("payment", local), meta={"dryRun": True})
