"""Unit tests for JWT denylist fail-closed behavior."""
from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from app.services import token_denylist as td


def test_is_jti_denied_fail_open_when_dev():
    settings = SimpleNamespace(auth_denylist_fail_closed=False, environment="development", sentry_dsn="")
    with (
        patch("app.services.token_denylist.get_settings", return_value=settings),
        patch("app.services.token_denylist.get_redis") as gr,
    ):
        gr.return_value.get.side_effect = ConnectionError("redis down")
        assert td.is_jti_denied("abc") is False


def test_is_jti_denied_fail_closed_in_production():
    settings = SimpleNamespace(auth_denylist_fail_closed=False, environment="production", sentry_dsn="")
    with (
        patch("app.services.token_denylist.get_settings", return_value=settings),
        patch("app.services.token_denylist.get_redis") as gr,
    ):
        gr.return_value.get.side_effect = ConnectionError("redis down")
        assert td.is_jti_denied("abc") is True


def test_is_jti_denied_fail_closed_flag():
    settings = SimpleNamespace(auth_denylist_fail_closed=True, environment="development", sentry_dsn="")
    with (
        patch("app.services.token_denylist.get_settings", return_value=settings),
        patch("app.services.token_denylist.get_redis") as gr,
    ):
        gr.return_value.get.side_effect = ConnectionError("redis down")
        assert td.is_jti_denied("abc") is True


def test_is_jti_denied_true_when_key_present():
    with patch("app.services.token_denylist.get_redis") as gr:
        mock = MagicMock()
        mock.get.return_value = b"1"
        gr.return_value = mock
        assert td.is_jti_denied("revoked") is True
