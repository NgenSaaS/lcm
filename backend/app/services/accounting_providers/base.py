"""Accounting provider adapter protocol."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol


@dataclass
class SyncResult:
    remote_id: str
    meta: dict[str, Any] | None = None


class AccountingAdapter(Protocol):
    provider: str

    def healthcheck(self) -> dict[str, Any]:
        ...

    def upsert_customer(self, payload: dict[str, Any], *, remote_id: str | None) -> SyncResult:
        ...

    def upsert_invoice(self, payload: dict[str, Any], *, remote_id: str | None) -> SyncResult:
        ...

    def record_payment(self, payload: dict[str, Any], *, remote_id: str | None) -> SyncResult:
        ...
