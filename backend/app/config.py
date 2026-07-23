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

    app_name: str = "Logistics CRM API"
    debug: bool = False

    database_url: str = "postgresql+psycopg://logistics:logistics@localhost:5432/logistics"
    # Migrations / DDL â€” direct Postgres (not via PgBouncer). Defaults to database_url.
    database_direct_url: str = ""
    # Optional read replica for reporting (defaults to primary).
    database_read_url: str = ""
    redis_url: str = "redis://localhost:6379/0"

    jwt_secret: str = "change-me-in-production-use-openssl-rand"
    jwt_algorithm: str = "HS256"
    jwt_access_expire_minutes: int = 30
    jwt_refresh_expire_days: int = 7

    cors_origins: str = (
        "http://localhost:5173,http://127.0.0.1:5173,"
        "http://localhost:3000,http://127.0.0.1:3000"
    )

    brevo_api_key: str = ""
    brevo_api_url: str = "https://api.brevo.com/v3/smtp/email"

    # When true, POST /auth/login accepts { email } only for seeded demo users (no password).
    # Keep false in production â€” dev Docker compose sets true explicitly.
    auth_allow_email_only: bool = False

    # Rate limits (per minute, Redis-backed).
    rate_limit_login_per_minute: int = 10
    rate_limit_brevo_send_per_minute: int = 30

    # OpenAPI /docs â€” disabled when false (recommended for production).
    openapi_docs_enabled: bool = True

    # Response security headers (API). HSTS is also set at nginx in production.
    security_hsts_enabled: bool = False
    security_hsts_max_age: int = 31536000
    security_csp: str = "default-src 'self'; frame-ancestors 'none'; base-uri 'self'"

    # OAuth / SSO (staff only). Set OAUTH_REDIRECT_BASE_URL to public API origin.
    oauth_redirect_base_url: str = "http://localhost:8000"
    oauth_frontend_base_url: str = "http://localhost:5173"
    oauth_google_enabled: bool = False
    oauth_google_client_id: str = ""
    oauth_google_client_secret: str = ""
    oauth_azure_enabled: bool = False
    oauth_azure_tenant_id: str = "common"
    oauth_azure_client_id: str = ""
    oauth_azure_client_secret: str = ""

    cache_ttl_seconds: int = 30
    list_count_cache_ttl_seconds: int = 300
    list_page_cache_ttl_seconds: int = 90
    user_auth_cache_ttl_seconds: int = 300

    # Per Uvicorn worker. Keep (workers Ã— (pool_size + max_overflow)) near PgBouncer default_pool_size.
    db_pool_size: int = 5
    db_max_overflow: int = 10
    db_pool_recycle_seconds: int = 1800

    # Uvicorn worker processes (production). Dev compose uses 1 worker + --reload.
    uvicorn_workers: int = 4
    shell_cache_ttl_seconds: int = 180
    reports_cache_ttl_seconds: int = 90
    report_mv_refresh_on_startup: bool = True

    # When true (e.g. TESTING=true), skip demo user seed on startup â€” tests seed their own data.
    testing: bool = False
    # Development/demo only. Production should create the first admin via the bootstrap script instead.
    seed_demo_staff_users: bool = False

    # Bulk import â€” Phase 1+: dedicated worker vs in-API poll loop.
    bulk_import_worker_enabled: bool = Field(default=True)
    bulk_import_worker_poll_seconds: float = 2.0
    bulk_import_maintenance_interval_seconds: int = 900
    bulk_import_stuck_job_minutes: int = 60
    bulk_import_file_retention_days: int = 30

    # Phase 2: Redis queue (falls back to DB poll when Redis unavailable).
    bulk_import_redis_queue_key: str = "bulk_import:queue"
    bulk_import_redis_cancelled_key: str = "bulk_import:cancelled"
    bulk_import_max_retries: int = 3

    # Phase 3: caps & performance (defaults; ui_settings can override max_rows / batch_size).
    bulk_import_max_upload_bytes: int = 10 * 1024 * 1024
    bulk_import_max_rows_default: int = 10000
    bulk_import_worker_batch_size_default: int = 20
    bulk_import_sync_timeout_seconds: int = 30
    bulk_import_row_delay_seconds: float = 0.0

    # Worker DB pool (separate from API when worker process sets bulk_import_worker_mode).
    bulk_import_worker_mode: bool = False
    bulk_import_worker_db_pool_size: int = 2
    bulk_import_worker_db_max_overflow: int = 3

    # Legacy identifier for the seeded primary super admin account (default ``u_admin``).
    first_super_admin_user_id: str = "u_admin"

    # HTML â†’ PDF: WeasyPrint matches CSS layout; PyMuPDF Story shrink-wraps some tables on Windows without GTK.
    # Env: PDF_ENGINE=auto | weasyprint | story (case-insensitive). Docker/production should use weasyprint.
    pdf_engine: Literal["auto", "weasyprint", "story"] = Field(default="auto")

    # Optional: HTTP WeasyPrint sidecar (docker compose `weasyprint` service), e.g. http://weasyprint:8080
    # When set, invoice/BL PDFs are rendered via POST /render on that service before in-process WeasyPrint.
    weasyprint_service_url: str = Field(default="")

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


@lru_cache
def get_settings() -> Settings:
    return Settings()

