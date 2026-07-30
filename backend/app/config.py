from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_WEAK_JWT_SECRETS = frozenset(
    {
        "change-me-in-production-use-openssl-rand",
        "dev-only-change-in-production",
        "change-me-use-openssl-rand-hex-32",
        "replace-with-openssl-rand-hex-32",
    }
)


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
    brevo_max_recipients_per_send: int = 50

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
    rate_limit_public_respond: str = "30/minute"
    rate_limit_brevo_send: str = "20/minute"
    # When True (default in production), use X-Forwarded-For / X-Real-IP for rate-limit keys
    trust_forwarded_for: bool = False

    # Cookie auth (httpOnly access + CSRF double-submit)
    auth_cookie_enabled: bool = True
    # When None: Secure cookies only if ENVIRONMENT=production.
    # Set AUTH_COOKIE_SECURE=false for local HTTP prod-posture (http://*.lcm.local).
    auth_cookie_secure: bool | None = Field(
        default=None,
        description="Force Secure flag on auth cookies; None = auto (Secure in production).",
    )
    csrf_header_name: str = "X-CSRF-Token"

    # Multi-tenancy
    root_domain: str = Field(
        default="",
        description="Apex domain for subdomain tenants, e.g. crm.example.com (no scheme).",
    )
    default_tenant_slug: str = Field(
        default="default",
        description="Slug used when Host has no tenant subdomain (legacy / apex).",
    )
    settings_encryption_key: str = Field(
        default="",
        description="Optional Fernet key for encrypting per-tenant secrets (Brevo API keys).",
    )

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
    app_version: str = "0.0.0"
    git_sha: str = ""

    # Stripe billing (optional until commercial SaaS)
    stripe_secret_key: str = ""
    stripe_webhook_secret: str = ""
    stripe_price_starter: str = ""
    stripe_price_growth: str = ""
    stripe_price_business: str = ""
    billing_enforce_subscriptions: bool = False  # off until Stripe configured / pilots need it
    root_url: str = ""  # e.g. https://crm.example.com — for invite/checkout URLs
    # Self-serve GA (public signup / audit box) — see docs/self-serve-ga-audit-pathway.html
    self_serve_signup_enabled: bool = False
    sandbox_default_days: int = 14
    audit_default_days: int = 30
    tenant_ttl_grace_hours: int = 24
    rate_limit_signup: str = "10/hour"
    rate_limit_audit_request: str = "5/hour"

    # When Redis is unavailable: True = treat tokens as denied (fail-closed). Recommended in production.
    auth_denylist_fail_closed: bool = False

    # Freight invoice payments (Razorpay) — distinct from Stripe SaaS subscription billing
    razorpay_key_id: str = ""
    razorpay_key_secret: str = ""
    razorpay_webhook_secret: str = ""

    # WhatsApp / SMS notifications (optional)
    twilio_account_sid: str = ""
    twilio_auth_token: str = ""
    twilio_from_number: str = ""
    meta_whatsapp_token: str = ""
    meta_whatsapp_phone_number_id: str = ""

    # Carrier tracking (optional API keys)
    fedex_client_id: str = ""
    fedex_client_secret: str = ""
    dhl_api_key: str = ""
    fedex_enabled: bool = True
    dhl_enabled: bool = True

    # Multi-provider carrier intel (Flag-off until keys + *_ENABLED flipped)
    searates_api_key: str = ""
    searates_enabled: bool = False
    vizion_api_key: str = ""
    vizion_webhook_secret: str = ""
    vizion_enabled: bool = False
    marinetraffic_api_key: str = ""
    marinetraffic_enabled: bool = False
    airlabs_api_key: str = ""
    airlabs_enabled: bool = False
    cargoai_api_key: str = ""
    cargoai_client_id: str = ""
    cargoai_client_secret: str = ""
    cargoai_webhook_secret: str = ""
    cargoai_enabled: bool = False
    rate_quote_cache_ttl_minutes: int = 30
    position_cache_min_minutes: int = 15
    provider_daily_position_cap: int = 200

    # Accounting sync OAuth apps (tenant tokens stored encrypted in DB)
    quickbooks_client_id: str = ""
    quickbooks_client_secret: str = ""
    quickbooks_redirect_uri: str = ""
    quickbooks_sandbox: bool = True
    zoho_client_id: str = ""
    zoho_client_secret: str = ""
    zoho_redirect_uri: str = ""
    xero_client_id: str = ""
    xero_client_secret: str = ""
    xero_redirect_uri: str = ""
    xero_webhook_key: str = ""

    # AI document extraction (optional LLM proxy)
    ai_doc_extract_enabled: bool = False
    ai_doc_extract_api_url: str = ""
    ai_doc_extract_api_key: str = ""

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
        """Ensure JWT secret meets minimum length."""
        if not v or len(str(v)) < 32:
            raise ValueError(
                "JWT_SECRET must be at least 32 characters. "
                "Generate with: openssl rand -hex 32"
            )
        return str(v)

    @field_validator("environment", mode="before")
    @classmethod
    def _normalize_environment(cls, v: object) -> str:
        s = str(v or "development").strip().lower()
        if s not in ("development", "staging", "production", "test"):
            return "development"
        return s

    @model_validator(mode="after")
    def _enforce_production_security(self) -> "Settings":
        """Reject insecure production configuration at startup."""
        if self.testing:
            return self
        env = (self.environment or "").lower()
        if env != "production":
            return self
        if self.auth_allow_email_only:
            raise ValueError(
                "AUTH_ALLOW_EMAIL_ONLY must be false when ENVIRONMENT=production"
            )
        secret = (self.jwt_secret or "").strip()
        if secret in _WEAK_JWT_SECRETS or secret.startswith("change-me") or secret.startswith("dev-only"):
            raise ValueError(
                "JWT_SECRET must not use a known weak/default value in production. "
                "Generate with: openssl rand -hex 32"
            )
        cors = (self.cors_origins or "").strip()
        if not cors or cors == "*":
            raise ValueError("CORS_ORIGINS must be an explicit allowlist in production")
        # Production sits behind nginx — enable forwarded IP for rate limits by default
        return self.model_copy(update={"trust_forwarded_for": True})


@lru_cache
def get_settings() -> Settings:
    return Settings()
