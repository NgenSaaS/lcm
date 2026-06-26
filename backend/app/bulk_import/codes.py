"""Business document code allocation for bulk import (DB-backed sequences)."""
from __future__ import annotations

import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.business_code import CodeAllocator, default_code_conventions
from app.models import Enquiry, Invoice, Quotation

_MODULE_PREFIX = {
    "enquiry": "ENQ",
    "quotation": "Q",
    "invoice": "INV",
}


def parse_code_sequence(code: str | None, module_key: str) -> int:
    """Extract numeric sequence from a business code such as ``ENQ-000042-06/2026``."""
    if not code or not str(code).strip():
        return 0
    prefix = _MODULE_PREFIX.get(module_key, "")
    c = str(code).strip()
    if prefix and not c.upper().startswith(prefix.upper()):
        return 0
    rest = c[len(prefix) :] if prefix else c
    rest = rest.lstrip("-_")
    m = re.match(r"^(\d+)", rest)
    return int(m.group(1)) if m else 0


def _max_seq(db: Session, model: type, column, module_key: str) -> int:
    mx = 0
    for val in db.scalars(select(column).where(column.isnot(None))):
        mx = max(mx, parse_code_sequence(val, module_key))
    return mx


def build_allocator(db: Session) -> CodeAllocator:
    """Seed allocator counters from existing document codes so imports continue numbering."""
    last = {
        "enquiry": _max_seq(db, Enquiry, Enquiry.enquiry_id, "enquiry"),
        "quotation": _max_seq(db, Quotation, Quotation.quote_id, "quotation"),
        "invoice": _max_seq(db, Invoice, Invoice.invoice_id, "invoice"),
    }
    return CodeAllocator(default_code_conventions(), last)


def next_display_code(allocator: CodeAllocator, module_key: str) -> str:
    return allocator.allocate(module_key)
