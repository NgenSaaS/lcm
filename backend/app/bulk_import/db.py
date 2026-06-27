"""Worker-scoped DB session (smaller pool than API)."""
from __future__ import annotations

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.config import get_settings

_settings = get_settings()
_pg_connect_args: dict = {}
if "pgbouncer" in _settings.database_url.lower():
    _pg_connect_args["prepare_threshold"] = None

_worker_engine = create_engine(
    _settings.database_url,
    pool_pre_ping=True,
    pool_size=_settings.bulk_import_worker_db_pool_size,
    max_overflow=_settings.bulk_import_worker_db_max_overflow,
    pool_recycle=_settings.db_pool_recycle_seconds,
    connect_args=_pg_connect_args,
)
WorkerSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=_worker_engine)
