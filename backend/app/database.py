import logging
from collections.abc import Generator

from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session, sessionmaker, DeclarativeBase

from app.config import get_settings

settings = get_settings()
_log = logging.getLogger(__name__)

# PgBouncer transaction pooling: disable server-side prepared statements (psycopg3).
_pg_connect_args: dict = {}
if "pgbouncer" in settings.database_url.lower():
    _pg_connect_args["prepare_threshold"] = None


def _make_engine(url: str):
    return create_engine(
        url,
        pool_pre_ping=True,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
        pool_recycle=settings.db_pool_recycle_seconds,
        connect_args=_pg_connect_args,
    )


engine = _make_engine(settings.database_url)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

# Alembic / DDL — bypass PgBouncer when DATABASE_DIRECT_URL is set.
_migration_url = settings.database_direct_url or settings.database_url
migration_engine = create_engine(_migration_url, pool_pre_ping=True)

# Optional read replica URL (reporting). Falls back to primary.
_read_url = (settings.database_read_url or "").strip() or settings.database_url
read_engine = _make_engine(_read_url) if _read_url != settings.database_url else engine
ReadSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=read_engine)


def ensure_schema_patches() -> None:
    """
    Idempotent patches for Postgres DBs that were created before a column was added to the ORM.
    Matches Alembic 002_user_avatar_url; safe if the column already exists.
    """
    if "postgresql" not in _migration_url.lower():
        return
    try:
        with migration_engine.begin() as conn:
            conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url VARCHAR(512)"))
    except Exception:
        _log.warning("ensure_schema_patches(users.avatar_url) failed", exc_info=True)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_read_db() -> Generator[Session, None, None]:
    """Read-optimized session (replica when configured)."""
    db = ReadSessionLocal()
    try:
        yield db
    finally:
        db.close()
