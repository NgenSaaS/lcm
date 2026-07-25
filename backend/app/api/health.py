"""Health and readiness endpoints."""
from __future__ import annotations

import os

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.config import get_settings
from app.database import SessionLocal
from app.redis_cache import get_redis

router = APIRouter()


def _build_meta() -> dict[str, str]:
    settings = get_settings()
    return {
        "version": settings.app_version or os.environ.get("VITE_APP_VERSION") or "0.0.0",
        "gitSha": (settings.git_sha or os.environ.get("GIT_SHA") or "")[:40],
        "environment": settings.environment,
    }


@router.get("/health")
def health():
    return {"status": "ok", **_build_meta()}


@router.get("/health/ready")
def health_ready():
    """Readiness: Postgres + Redis must respond."""
    checks: dict[str, str] = {}
    ok = True
    try:
        with SessionLocal() as db:
            db.execute(text("SELECT 1"))
        checks["postgres"] = "ok"
    except Exception as e:
        checks["postgres"] = f"error:{type(e).__name__}"
        ok = False
    try:
        get_redis().ping()
        checks["redis"] = "ok"
    except Exception as e:
        checks["redis"] = f"error:{type(e).__name__}"
        ok = False
    try:
        settings = get_settings()
        depth = get_redis().llen(settings.bulk_import_redis_queue_key)
        checks["bulkImportQueueDepth"] = str(int(depth or 0))
    except Exception:
        checks["bulkImportQueueDepth"] = "unknown"

    body = {"status": "ready" if ok else "not_ready", "checks": checks, **_build_meta()}
    return JSONResponse(status_code=200 if ok else 503, content=body)
