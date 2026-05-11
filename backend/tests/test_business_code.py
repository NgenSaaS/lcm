"""Document code formatting (aligned with ``src/services/businessCodeGenerator.js``)."""
from __future__ import annotations

from datetime import date

from app.business_code import CodeAllocator, format_business_code, merge_code_conventions


def test_format_business_code_no_date():
    conv = merge_code_conventions(
        {"enquiry": {"prefix": "E", "suffix": "X", "digits": 4, "appendDate": False, "datePattern": "MM/YYYY", "separator": "-"}}
    )
    assert format_business_code("enquiry", 1, conv, on_date=date(2026, 4, 29)) == "E-0001-X"


def test_format_business_code_with_date_mm_yyyy():
    conv = merge_code_conventions(
        {"quotation": {"prefix": "Q", "suffix": "", "digits": 3, "appendDate": True, "datePattern": "MM/YYYY", "separator": "/"}}
    )
    assert format_business_code("quotation", 7, conv, on_date=date(2026, 4, 29)) == "Q/007/04/2026"


def test_allocator_advances_per_module():
    alloc = CodeAllocator.from_settings(None, {"enquiry": 0, "quotation": 5, "invoice": 0})
    assert alloc.allocate("enquiry", on_date=date(2026, 1, 1)) == "ENQ-000001-01/2026"
    assert alloc.allocate("enquiry", on_date=date(2026, 1, 1)) == "ENQ-000002-01/2026"
    assert alloc.allocate("quotation", on_date=date(2026, 1, 1)) == "Q-000006-01/2026"
