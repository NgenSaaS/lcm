from app.services.enquiry_normalize import (
    normalize_enquiry_dict,
    normalize_enquiry_write,
    pricing_lines_from_form,
    route_banner_label,
)
from app.schemas.enquiry import EnquiryWrite, LineItemWrite


def test_route_banner_label():
    assert route_banner_label("INNSA", "Mumbai") == "INNSA / Mumbai"
    assert route_banner_label("INNSA", "") == "INNSA"
    assert route_banner_label("", "Mumbai") == "Mumbai"
    assert route_banner_label("", "") == ""


def test_pricing_lines_from_cargo_and_services():
    lines = pricing_lines_from_form(
        [{"id": "c1", "description": "Electronics", "quantity": 12}],
        ["Cargo Insurance", "Customs Clearance (Dest.)"],
        [],
    )
    assert len(lines) == 3
    assert lines[0]["description"] == "Electronics"
    assert lines[0]["quantity"] == 12
    assert lines[1]["description"] == "Cargo Insurance"
    assert lines[2]["description"] == "Customs Clearance (Dest.)"


def test_normalize_enquiry_dict_merges_budget_and_route():
    out = normalize_enquiry_dict(
        {
            "originPortCode": "INNSA",
            "originCity": "Mumbai",
            "destPortCode": "USLAX",
            "destCity": "Los Angeles",
            "declaredValueUsd": 42000,
            "serviceType": "sea",
            "modeType": "FCL",
            "cargoLines": [{"id": "c1", "description": "Widgets", "quantity": 5}],
            "additionalServiceTags": ["Cargo Insurance"],
        }
    )
    assert out["routePolText"] == "INNSA / Mumbai"
    assert out["routePodText"] == "USLAX / Los Angeles"
    assert out["targetBudget"] == 42000
    assert out["declaredValueUsd"] is None
    assert out["seaLoadType"] == "FCL"
    assert len(out["lineItems"]) == 2


def test_normalize_enquiry_write_derives_route(client, auth_headers):
    r = client.post(
        "/api/clients",
        headers=auth_headers,
        json={"clientName": "RouteCo", "email": "route@test.com", "phone": "+1"},
    )
    cid = r.json()["id"]
    r = client.post(
        "/api/enquiries",
        headers=auth_headers,
        json={
            "clientId": cid,
            "serviceType": "sea",
            "modeType": "FCL",
            "originPortCode": "INNSA",
            "originCity": "Mumbai",
            "destPortCode": "USLAX",
            "destCity": "Los Angeles",
            "commodityDescription": "Widgets",
            "lineItems": [{"description": "Widgets", "quantity": 1}],
        },
    )
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["routePolText"] == "INNSA / Mumbai"
    assert body["routePodText"] == "USLAX / Los Angeles"
    assert body.get("declaredValueUsd") in (None, 0)


def test_normalize_enquiry_write_model():
    p = EnquiryWrite(
        client_id="c1",
        commodity_description="Goods",
        line_items=[LineItemWrite(description="Line 1", quantity=1)],
        origin_port_code="ORD",
        origin_city="Chicago",
        declared_value_usd=9000,
    )
    out = normalize_enquiry_write(p)
    assert out.route_pol_text == "ORD / Chicago"
    assert out.target_budget == 9000
    assert out.declared_value_usd is None
