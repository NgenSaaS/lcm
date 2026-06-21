"""Report demo seed — small curated dataset for management report walkthroughs."""
from __future__ import annotations

from app.crud.reports import build_reports_bundle
from app.models import Client
from app.report_demo_seed import MARKER_CLIENT, remove_report_demo_data, seed_report_demo_data


def test_report_demo_seed_covers_tabs(client, auth_headers, db_session):
    remove_report_demo_data(db_session)
    out = seed_report_demo_data(db_session, replace=True)
    assert out["ok"] is True
    assert db_session.get(Client, MARKER_CLIENT)

    bundle = build_reports_bundle(db_session, preset="last_12")
    k = bundle["kpis"]
    assert k["enquiries"] >= 15
    assert k["quotations"] >= 8
    assert k["invoices"] >= 8
    assert k["collected"] > 0
    assert k["outstanding"] > 0

    assert len(bundle["byService"]) >= 3
    assert len(bundle["quoteStatus"]) >= 3
    assert len(bundle["invPay"]) >= 2
    assert len(bundle["salesLeaderboard"]) >= 4
    assert len(bundle["pricingLoad"]) >= 1
    assert bundle["funnel"]["enquiries"] >= 15
    assert bundle["overdue"]["overdueCount"] >= 1

    aging = {b["name"]: b for b in bundle["aging"]}
    assert aging["1–30 days past due"]["count"] >= 1
    assert aging["90+ days past due"]["count"] >= 1

    remove_report_demo_data(db_session)
