"""Redis queue for bulk import jobs (Phase 2)."""
from __future__ import annotations

import logging

from app.config import get_settings
from app.redis_cache import get_redis

_log = logging.getLogger(__name__)


def enqueue_import_job(job_id: str) -> bool:
    """Push job id onto the worker queue. Returns False if Redis is unavailable."""
    try:
        client = get_redis()
        client.lpush(get_settings().bulk_import_redis_queue_key, job_id)
        return True
    except Exception:
        _log.warning("bulk import enqueue failed for job %s", job_id, exc_info=True)
        return False


def dequeue_import_job(timeout_seconds: float = 2.0) -> str | None:
    """Blocking pop from queue; returns job id or None on timeout / error."""
    try:
        client = get_redis()
        result = client.brpop(
            get_settings().bulk_import_redis_queue_key,
            timeout=max(1, int(timeout_seconds)),
        )
        if not result:
            return None
        _key, job_id = result
        return str(job_id)
    except Exception:
        _log.debug("bulk import dequeue idle or failed", exc_info=True)
        return None


def mark_job_cancelled(job_id: str) -> None:
    try:
        client = get_redis()
        client.sadd(get_settings().bulk_import_redis_cancelled_key, job_id)
    except Exception:
        _log.debug("mark_job_cancelled redis failed for %s", job_id, exc_info=True)


def is_job_cancelled(job_id: str) -> bool:
    try:
        client = get_redis()
        return bool(client.sismember(get_settings().bulk_import_redis_cancelled_key, job_id))
    except Exception:
        return False


def clear_cancelled_marker(job_id: str) -> None:
    try:
        client = get_redis()
        client.srem(get_settings().bulk_import_redis_cancelled_key, job_id)
    except Exception:
        pass
