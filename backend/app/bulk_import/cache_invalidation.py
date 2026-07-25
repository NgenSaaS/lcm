"""Invalidate list caches after a bulk import job completes."""
from __future__ import annotations

from app.bulk_import.definitions import EntityType
from app.crud.list_query import invalidate_list_cache, tenant_list_keys


def invalidate_caches_for_entity(entity_type: EntityType) -> None:
    mapping: dict[EntityType, str] = {
        "clients": "clients",
        "enquiries": "enquiries",
        "enquiry_line_items": "enquiries",
        "quotations": "quotations",
        "invoices": "invoices",
        "bl": "shipments",
    }
    entity = mapping.get(entity_type)
    if entity:
        invalidate_list_cache(*tenant_list_keys(entity))
