"""Rate limiting and Brevo settings security tests."""
from __future__ import annotations

from unittest.mock import patch

from app.crud.settings import is_api_key_update, mask_api_key


def test_mask_api_key():
    assert mask_api_key("") == ""
    assert mask_api_key("xkeysib-secret-key-1234").endswith("1234")
    assert mask_api_key("xkeysib-secret-key-1234").startswith("*")


def test_is_api_key_update():
    assert is_api_key_update(None) is False
    assert is_api_key_update("") is False
    assert is_api_key_update("********1234") is False
    assert is_api_key_update("xkeysib-new-key") is True


def test_login_rate_limit(client):
    with patch("app.api.auth.enforce_rate_limit") as mock_rl:
        from fastapi import HTTPException, status

        mock_rl.side_effect = HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many requests. Try again later.",
        )
        r = client.post("/api/auth/login", json={"email": "admin@demo.com"})
        assert r.status_code == 429
