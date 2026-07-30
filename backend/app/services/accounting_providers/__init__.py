"""Provider registry."""
from __future__ import annotations

from typing import Any, Callable

from app.config import get_settings
from app.services.accounting_providers.fake import FakeAccountingAdapter
from app.services.accounting_providers.quickbooks import QuickBooksAdapter
from app.services.accounting_providers.tally_prime import TallyPrimeAdapter
from app.services.accounting_providers.xero import XeroAdapter
from app.services.accounting_providers.zoho_books import ZohoBooksAdapter

PROVIDERS = ("none", "fake", "quickbooks", "zoho_books", "xero", "tally_prime")
SYNC_MODES = ("on_paid", "on_issued", "manual")


def get_adapter(
    provider: str,
    *,
    access_token: str | None = None,
    refresh_token: str | None = None,
    realm_id: str | None = None,
    org_id: str | None = None,
    data_center: str | None = None,
    mappings: dict[str, Any] | None = None,
    on_tokens_refreshed: Callable[[str, str], None] | None = None,
    idempotency_key: str | None = None,
):
    p = (provider or "none").strip().lower()
    cfg = get_settings()
    if p == "fake":
        return FakeAccountingAdapter()
    if p == "quickbooks":
        return QuickBooksAdapter(
            access_token=access_token,
            refresh_token=refresh_token,
            realm_id=realm_id,
            mappings=mappings,
            sandbox=bool(getattr(cfg, "quickbooks_sandbox", True)),
            on_tokens_refreshed=on_tokens_refreshed,
            client_id=getattr(cfg, "quickbooks_client_id", "") or "",
            client_secret=getattr(cfg, "quickbooks_client_secret", "") or "",
        )
    if p == "zoho_books":
        return ZohoBooksAdapter(
            access_token=access_token,
            refresh_token=refresh_token,
            org_id=org_id,
            data_center=data_center,
            mappings=mappings,
            on_tokens_refreshed=on_tokens_refreshed,
            client_id=getattr(cfg, "zoho_client_id", "") or "",
            client_secret=getattr(cfg, "zoho_client_secret", "") or "",
        )
    if p == "xero":
        return XeroAdapter(
            access_token=access_token,
            refresh_token=refresh_token,
            org_id=org_id,
            mappings=mappings,
            on_tokens_refreshed=on_tokens_refreshed,
            client_id=getattr(cfg, "xero_client_id", "") or "",
            client_secret=getattr(cfg, "xero_client_secret", "") or "",
            idempotency_key=idempotency_key,
        )
    if p == "tally_prime":
        return TallyPrimeAdapter(mappings=mappings)
    raise ValueError(f"Unknown or disabled accounting provider: {provider}")
