"""Business document code allocation for bulk import (DB-backed sequences)."""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.business_code import CodeAllocator, default_code_conventions, parse_code_sequence
from app.models import Client, Enquiry, Invoice, Quotation, Shipment


def _max_seq(db: Session, model: type, column, module_key: str) -> int:
    mx = 0
    for val in db.scalars(select(column).where(column.isnot(None))):
        mx = max(mx, parse_code_sequence(val, module_key))
    return mx


def build_allocator(db: Session) -> CodeAllocator:
    """Seed allocator counters from existing document codes so imports continue numbering."""
    last = {
        "client": _max_seq(db, Client, Client.id, "client"),
        "enquiry": _max_seq(db, Enquiry, Enquiry.enquiry_id, "enquiry"),
        "quotation": _max_seq(db, Quotation, Quotation.quote_id, "quotation"),
        "invoice": _max_seq(db, Invoice, Invoice.invoice_id, "invoice"),
        "bl": _max_seq(db, Shipment, Shipment.tracking_public_id, "bl"),
    }
    return CodeAllocator(default_code_conventions(), last)


def next_display_code(allocator: CodeAllocator, module_key: str) -> str:
    return allocator.allocate(module_key)


def resolve_display_code(
    allocator: CodeAllocator,
    module_key: str,
    manual: str | None,
) -> str:
    """Use a supplied legacy ref when present; otherwise allocate the next sequence code."""
    ref = (manual or "").strip()
    if ref:
        allocator.note_existing_code(module_key, ref)
        return ref
    return next_display_code(allocator, module_key)
