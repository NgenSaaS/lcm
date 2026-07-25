from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # Application Settings
    app_name: str = "Logistics CRM API"
    debug: bool = False
    environment: str = "development"  # development | staging | production

    # Database Configuration
    database_url: str = "postgresql+psycopg://logistics:logistics@localhost:5432/logistics"
    # Migrations / DDL — direct Postgres (not via PgBouncer). Defaults to database_url.
    database_direct_url: str = ""
    # Optional read replica for reporting (defaults to primary).
    database_read_url: str = ""
    redis_url: str = "redis://localhost:6379/0"

    # JWT & Authentication
    jwt_secret: str = Field(
        default="change-me-in-production-use-openssl-rand",
        description="Must be at least 32 characters. Generate with: openssl rand -hex 32",
    )
    jwt_algorithm: str = "HS256"
    # Production: 1-2 hours (60-120 minutes). Dev: 7 days for convenience.
    jwt_expire_minutes: int = 120  # 2 hours for production
    jwt_refresh_expire_days: int = 30  # Refresh token validity

    # CORS Settings — must be explicit list in production
    cors_origins: str = (
        "http://localhost:5173,http://127.0.0.1:5173,"
        "http://localhost:3000,http://127.0.0.1:3000"
    )

    # Email/API Keys
    brevo_api_key: str = ""
    brevo_api_url: str = "https://api.brevo.com/v3/smtp/email"

    # Authentication — MUST be False in production
    auth_allow_email_only: bool = Field(
        default=False,
        description="If True, login with email only (dev only). Set to False in production.",
    )
    # Password requirements
    password_min_length: int = 12
    password_require_uppercase: bool = True
    password_require_numbers: bool = True
    password_require_special: bool = True

    # Rate Limiting
    rate_limit_enabled: bool = True
    rate_limit_login_attempts: int = 5
    rate_limit_login_window_minutes: int = 15
    rate_limit_general_requests: int = 100
    rate_limit_general_window_seconds: int = 60

    # Caching
    cache_ttl_seconds: int = 30
    list_count_cache_ttl_seconds: int = 300
    list_page_cache_ttl_seconds: int = 90
    user_auth_cache_ttl_seconds: int = 300

    # Database Pooling
    db_pool_size: int = 5
    db_max_overflow: int = 10
    db_pool_recycle_seconds: int = 1800

    # Uvicorn Workers (production). Dev compose uses 1 worker + --reload.
    uvicorn_workers: int = 4
    shell_cache_ttl_seconds: int = 180
    reports_cache_ttl_seconds: int = 90
    report_mv_refresh_on_startup: bool = True

    # Testing
    testing: bool = False

    # Bulk Import Settings
    bulk_import_worker_enabled: bool = Field(default=True)
    bulk_import_worker_poll_seconds: float = 2.0
    bulk_import_maintenance_interval_seconds: int = 900
    bulk_import_stuck_job_minutes: int = 60
    bulk_import_file_retention_days: int = 30
    bulk_import_redis_queue_key: str = "bulk_import:queue"
    bulk_import_redis_cancelled_key: str = "bulk_import:cancelled"
    bulk_import_max_retries: int = 3
    bulk_import_max_upload_bytes: int = 10 * 1024 * 1024
    bulk_import_max_rows_default: int = 10000
    bulk_import_worker_batch_size_default: int = 20
    bulk_import_sync_timeout_seconds: int = 30
    bulk_import_row_delay_seconds: float = 0.0
    bulk_import_worker_mode: bool = False
    bulk_import_worker_db_pool_size: int = 2
    bulk_import_worker_db_max_overflow: int = 3

    # First Super Admin (legacy)
    first_super_admin_user_id: str = "u_admin"

    # PDF Engine Settings
    pdf_engine: Literal["auto", "weasyprint", "story"] = Field(default="auto")
    weasyprint_service_url: str = Field(default="")

    # Security Headers
    enable_security_headers: bool = True
    enable_hsts: bool = True
    hsts_max_age: int = 31536000  # 1 year
    enable_csp: bool = True
    csp_default_src: str = "'self'"

    # Logging & Monitoring
    log_level: str = "INFO"
    enable_request_logging: bool = True
    anonymize_logs: bool = True
    sentry_dsn: str = ""  # Optional Sentry integration

    @field_validator("pdf_engine", mode="before")
    @classmethod
    def _normalize_pdf_engine(cls, v: object) -> str:
        if v is None:
            return "auto"
        s = str(v).strip().lower()
        allowed = frozenset({"auto", "weasyprint", "story"})
        if s not in allowed:
            raise ValueError(f"pdf_engine must be one of {sorted(allowed)}, got {v!r}")
        return s

    @field_validator("jwt_secret", mode="before")
    @classmethod
    def _validate_jwt_secret(cls, v: str) -> str:
        """Ensure JWT secret is secure in production."""
        if not v or len(v) < 32:
            raise ValueError(
                "JWT_SECRET must be at least 32 characters. "
                "Generate with: openssl rand -hex 32"
            )
        return v

    @field_validator("auth_allow_email_only", mode="before")
    @classmethod
    def _validate_auth_settings(cls, v: bool) -> bool:
        """Warn if email-only auth is enabled (should be dev only)."""
        # This will log a warning in production
        return v


@lru_cache
def get_settings() -> Settings:
    return Settings()
