"""Reports API uses materialized views."""
from __future__ import annotations


def test_reports_bundle_endpoint(client, auth_headers):
    r = client.get(
        "/api/analytics/reports",
        params={"preset": "ytd"},
        headers=auth_headers,
    )
    assert r.status_code == 200
    body = r.json()
    assert "kpis" in body
    assert "trend" in body
    assert "funnel" in body
    assert isinstance(body["kpis"].get("enquiries"), int)
    assert "pipelineValue" in body["kpis"]
    assert body["kpis"]["pipelineValue"] is not None
