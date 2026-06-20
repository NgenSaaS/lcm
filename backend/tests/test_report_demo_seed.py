"""Tests for document numbering loader and report demo seed."""
from __future__ import annotations

import json
from pathlib import Path

from app.demo_users import demo_pricing_user_ids, demo_staff_ids_for_role
from app.models import Enquiry
from app.report_demo_seed import (
    RPT_ENQ_PREFIX,
    _build_scenarios,
    remove_report_demo_data,
    report_demo_data_status,
    seed_report_demo_data,
)
from app.seed_document_numbering import load_seed_document_numbering, parse_document_numbering_payload


def test_parse_document_numbering_payload_direct():
    raw = {"codeConventions": {"enquiry": {"prefix": "E"}}, "codeCounters": {"enquiry": 3}}
    conv, counters = parse_document_numbering_payload(raw)
    assert conv["enquiry"]["prefix"] == "E"
    assert counters["enquiry"] == 3


def test_parse_document_numbering_payload_persist_export():
    raw = {"state": {"codeConventions": {"invoice": {"prefix": "I"}}, "codeCounters": {"invoice": 9}}}
    conv, counters = parse_document_numbering_payload(raw)
    assert conv["invoice"]["prefix"] == "I"
    assert counters["invoice"] == 9


def test_load_seed_document_numbering_from_file(tmp_path: Path):
    p = tmp_path / "numbering.json"
    p.write_text(
        json.dumps(
            {
                "codeConventions": {
                    "enquiry": {
                        "prefix": "RX",
                        "suffix": "",
                        "digits": 4,
                        "appendDate": False,
                        "datePattern": "MM/YYYY",
                        "separator": "-",
                    }
                },
                "codeCounters": {"enquiry": 10},
            }
        ),
        encoding="utf-8",
    )
    conv, counters = load_seed_document_numbering(p)
    assert conv is not None
    assert conv["enquiry"]["prefix"] == "RX"
    assert counters["enquiry"] == 10


def test_report_scenarios_cover_all_sales_and_pricing_users():
    sales = set(demo_staff_ids_for_role("sales") + demo_staff_ids_for_role("admin") + demo_staff_ids_for_role("boss"))
    pricing = set(demo_pricing_user_ids())
    scenarios = _build_scenarios()
    covered_sales = {s.sales_user_id for s in scenarios}
    covered_pricing = set()
    for s in scenarios:
        covered_pricing.update(s.pricing_user_ids)
    assert sales <= covered_sales
    assert pricing <= covered_pricing
    statuses = {s.enquiry_status for s in scenarios}
    assert "New" in statuses and "Closed" in statuses
    quote_statuses = {s.quote_status for s in scenarios if s.quote_status}
    assert quote_statuses >= {"Draft", "Sent", "Accepted", "Rejected"}


def test_seed_report_demo_data(db):
    out = seed_report_demo_data(db, replace=True)
    assert out["ok"] is True
    assert out["enquiries"] > 0
    assert out["quotations"] > 0
    assert out["invoices"] > 0
    assert report_demo_data_status(db)["installed"] is True

    enq = db.get(Enquiry, f"{RPT_ENQ_PREFIX}001")
    assert enq is not None
    assert enq.assigned_sales_user_id

    remove_report_demo_data(db)
    assert report_demo_data_status(db)["installed"] is False


def test_seed_report_demo_respects_code_conventions(db):
    conv = {
        "enquiry": {
            "prefix": "RPT-E",
            "suffix": "",
            "digits": 4,
            "appendDate": False,
            "datePattern": "MM/YYYY",
            "separator": "/",
        }
    }
    out = seed_report_demo_data(db, replace=True, code_conventions=conv, code_counters={"enquiry": 0})
    assert out["ok"] is True
    row = db.get(Enquiry, f"{RPT_ENQ_PREFIX}001")
    assert row is not None
    assert str(row.enquiry_id or "").startswith("RPT-E/")
    remove_report_demo_data(db)


def test_seed_demo_data_uses_settings_document_numbering(db, monkeypatch):
    import app.demo_seed as demo_seed_module
    from app.crud.settings import put_document_numbering_settings
    from app.demo_seed import seed_demo_data
    from app.schemas.settings import DocumentNumberingSettingsWrite

    put_document_numbering_settings(
        db,
        DocumentNumberingSettingsWrite.model_validate(
            {
                "codeConventions": {
                    "enquiry": {
                        "prefix": "CLI",
                        "suffix": "Z",
                        "digits": 3,
                        "appendDate": False,
                        "datePattern": "MM/YYYY",
                        "separator": "-",
                    }
                },
                "codeCounters": {"enquiry": 0, "quotation": 0, "invoice": 0},
            }
        ),
    )

    monkeypatch.setattr(demo_seed_module, "BULK_COUNT", 0)
    seed_demo_data(db, replace=True)
    row = db.get(Enquiry, "sample_enq_new_air")
    assert row is not None
    assert str(row.enquiry_id or "").startswith("CLI-")
