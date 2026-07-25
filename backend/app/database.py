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


def ensure_shipment_schema_patches() -> None:
    """
    Idempotent repair for DBs stamped at Alembic head without migration 005 objects
    (e.g. old VPS volume, manual ``alembic stamp``). Matches ``005_shipments_tracking``.
    """
    if "postgresql" not in _migration_url.lower():
        return
    try:
        with migration_engine.begin() as conn:
            conn.execute(
                text(
                    """
                    CREATE TABLE IF NOT EXISTS lk_shipment_tracking_status (
                        code VARCHAR(64) PRIMARY KEY,
                        label VARCHAR(255) NOT NULL,
                        sort_order INT NOT NULL DEFAULT 0
                    );
                    INSERT INTO lk_shipment_tracking_status (code, label, sort_order) VALUES
                        ('to_be_picked_up', 'To be picked up', 10),
                        ('loaded', 'Loaded', 20),
                        ('in_transit', 'In transit', 30),
                        ('delivered', 'Delivered', 40),
                        ('delayed', 'Delayed', 50)
                    ON CONFLICT (code) DO NOTHING;

                    INSERT INTO lk_user_role (code, label, sort_order) VALUES
                        ('client_portal', 'Client portal', 50)
                    ON CONFLICT (code) DO NOTHING;

                    ALTER TABLE users ADD COLUMN IF NOT EXISTS client_id VARCHAR(64)
                        REFERENCES clients(id) ON DELETE SET NULL;

                    CREATE INDEX IF NOT EXISTS ix_users_client_id ON users(client_id);

                    CREATE TABLE IF NOT EXISTS shipments (
                        id VARCHAR(64) PRIMARY KEY,
                        tracking_public_id VARCHAR(64) NOT NULL UNIQUE,
                        client_id VARCHAR(64) NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
                        invoice_id VARCHAR(64) NOT NULL UNIQUE REFERENCES invoices(id) ON DELETE CASCADE,
                        status_code VARCHAR(64) NOT NULL REFERENCES lk_shipment_tracking_status(code)
                            ON DELETE RESTRICT,
                        location_label TEXT,
                        latitude NUMERIC(11, 7),
                        longitude NUMERIC(11, 7),
                        last_status_at TIMESTAMPTZ,
                        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
                    );
                    CREATE INDEX IF NOT EXISTS ix_shipments_client_id ON shipments(client_id);
                    CREATE INDEX IF NOT EXISTS ix_shipments_tracking_public_id ON shipments(tracking_public_id);
                    """
                )
            )
    except Exception:
        _log.warning("ensure_shipment_schema_patches failed", exc_info=True)
        raise


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    from app.tenant_context import apply_rls_session, get_current_tenant_id, is_platform_mode

    db = SessionLocal()
    try:
        try:
            apply_rls_session(
                db,
                get_current_tenant_id(),
                platform=is_platform_mode(),
            )
        except Exception:
            _log.debug("SET LOCAL app.tenant_id skipped", exc_info=True)
        yield db
    finally:
        db.close()


def get_read_db() -> Generator[Session, None, None]:
    """Read-optimized session (replica when configured)."""
    from app.tenant_context import apply_rls_session, get_current_tenant_id, is_platform_mode

    db = ReadSessionLocal()
    try:
        try:
            apply_rls_session(
                db,
                get_current_tenant_id(),
                platform=is_platform_mode(),
            )
        except Exception:
            _log.debug("SET LOCAL app.tenant_id skipped (read)", exc_info=True)
        yield db
    finally:
        db.close()
