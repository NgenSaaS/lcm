"""Invalidate list caches after a bulk import job completes."""
from __future__ import annotations

from app.bulk_import.definitions import EntityType
from app.crud.list_query import invalidate_list_cache


def invalidate_caches_for_entity(entity_type: EntityType) -> None:
    mapping: dict[EntityType, tuple[str, str]] = {
        "clients": ("crm:clients:count", "crm:clients:page:"),
        "enquiries": ("crm:enquiries:count", "crm:enquiries:page:"),
        "enquiry_line_items": ("crm:enquiries:count", "crm:enquiries:page:"),
        "quotations": ("crm:quotations:count", "crm:quotations:page:"),
        "invoices": ("crm:invoices:count", "crm:invoices:page:"),
        "bl": ("crm:shipments:count", "crm:shipments:page:"),
    }
    keys = mapping.get(entity_type)
    if keys:
        invalidate_list_cache(keys[0], keys[1])
