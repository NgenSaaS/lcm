"""Reports API — sales rep focus filter."""
from __future__ import annotations

from app.crud.reports import build_reports_bundle
from app.report_demo_seed import U_SALES_APAC, remove_report_demo_data, seed_report_demo_data


def test_reports_sales_user_filter_query_param(client, auth_headers, db_session):
    remove_report_demo_data(db_session)
    seed_report_demo_data(db_session, replace=True)

    all_r = client.get(
        "/api/analytics/reports",
        params={"preset": "ytd"},
        headers=auth_headers,
    )
    assert all_r.status_code == 200
    all_enq = all_r.json()["kpis"]["enquiries"]
    assert all_enq >= 2

    mei_r = client.get(
        "/api/analytics/reports",
        params={"preset": "ytd", "salesUserId": U_SALES_APAC},
        headers=auth_headers,
    )
    assert mei_r.status_code == 200
    mei_body = mei_r.json()
    mei_enq = mei_body["kpis"]["enquiries"]
    assert mei_enq >= 2
    assert mei_enq < all_enq

    row = next((r for r in mei_body["salesLeaderboard"] if r["userId"] == U_SALES_APAC), None)
    assert row is not None
    assert row["enquiries"] >= 2

    bundle = build_reports_bundle(db_session, preset="ytd", sales_user_id=U_SALES_APAC)
    assert bundle["kpis"]["enquiries"] == mei_enq

    remove_report_demo_data(db_session)
