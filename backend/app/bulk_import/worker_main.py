"""Dedicated bulk import worker entry point (Phase 1).

Usage:
  python -m app.bulk_import.worker_main
"""
from __future__ import annotations

import asyncio
import logging
import sys

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
_log = logging.getLogger("bulk_import.worker_main")


def main() -> int:
    from app.config import get_settings

    settings = get_settings()
    if not settings.bulk_import_worker_enabled:
        _log.error("BULK_IMPORT_WORKER_ENABLED is false — exiting")
        return 1

    _log.info(
        "Starting bulk import worker (poll=%ss, maintenance=%ss)",
        settings.bulk_import_worker_poll_seconds,
        settings.bulk_import_maintenance_interval_seconds,
    )
    from app.bulk_import.worker import bulk_import_worker_loop

    try:
        asyncio.run(bulk_import_worker_loop(use_worker_pool=True))
    except KeyboardInterrupt:
        _log.info("Worker stopped")
    return 0


if __name__ == "__main__":
    sys.exit(main())
