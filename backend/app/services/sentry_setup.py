"""Optional Sentry init with tenant tags."""
from __future__ import annotations

import logging

from app.config import get_settings

_log = logging.getLogger(__name__)
_initialized = False


def init_sentry() -> None:
    global _initialized
    if _initialized:
        return
    settings = get_settings()
    dsn = (settings.sentry_dsn or "").strip()
    if not dsn:
        return
    try:
        import sentry_sdk
        from sentry_sdk.integrations.fastapi import FastApiIntegration
        from sentry_sdk.integrations.sqlalchemy import SqlalchemyIntegration

        def _before_send(event, hint):  # noqa: ARG001
            try:
                from app.tenant_context import get_current_tenant_id, get_current_tenant_slug

                tid = get_current_tenant_id()
                slug = get_current_tenant_slug()
                if tid or slug:
                    event.setdefault("tags", {})
                    if tid:
                        event["tags"]["tenant_id"] = tid
                    if slug:
                        event["tags"]["tenant_slug"] = slug
            except Exception:
                pass
            return event

        sentry_sdk.init(
            dsn=dsn,
            environment=settings.environment,
            release=settings.git_sha or settings.app_version,
            integrations=[FastApiIntegration(), SqlalchemyIntegration()],
            before_send=_before_send,
            traces_sample_rate=0.05 if settings.environment == "production" else 0.0,
        )
        _initialized = True
        _log.info("Sentry initialized")
    except Exception:
        _log.warning("Sentry init failed", exc_info=True)
