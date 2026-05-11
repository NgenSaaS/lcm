"""Asserts v_* view JSON for clients matches the shape expected by the UI contract."""

def test_v_clients_data_shape(client, auth_headers):
    r = client.post(
        "/api/clients",
        headers=auth_headers,
        json={"clientName": "Snap", "email": "s@s.com", "phone": "1"},
    )
    assert r.status_code == 201, r.text
    row = r.json()
    for k in ("id", "clientName", "email", "phone", "status"):
        assert k in row
    assert row["clientName"] == "Snap"
