import asyncio
import logging
import re
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware

from app.api import api_router, public_router
from app.config import get_settings
from app.database import (
    SessionLocal,
    ensure_schema_patches,
    ensure_shipment_schema_patches,
    migration_engine,
)
from app.services.report_views import ensure_report_materialized_views
from app.bootstrap_db import bootstrap
from app.crud import email_template as email_template_crud
from app.demo_users import commit_demo_staff_users
from app.middleware import (
    SecurityHeadersMiddleware,
    RequestLoggingMiddleware,
    CSRFProtectionMiddleware,
    InputValidationMiddleware,
    TenantMiddleware,
)
from app.logging_config import setup_logging
from app.security import get_security_headers, limiter
from app.services.sentry_setup import init_sentry

# Setup logging
setup_logging()
init_sentry()

settings = get_settings()
_log = logging.getLogger(__name__)

# Local dev: any port on localhost / 127.0.0.1 (Vite etc.)
_LOCAL_DEV_ORIGIN = re.compile(r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$")

# Wildcard tenant subdomains of ROOT_DOMAIN (mirrors CORS allow_origin_regex).
_root_domain_cfg = (settings.root_domain or "").strip().lstrip(".").lower()
if _root_domain_cfg:
    _scheme_cfg = "https?" if settings.environment == "development" else "https"
    _ROOT_DOMAIN_ORIGIN = re.compile(
        rf"^{_scheme_cfg}://([a-z0-9-]+\.)?{re.escape(_root_domain_cfg)}(:\d+)?$"
    )
else:
    _ROOT_DOMAIN_ORIGIN = None


def _cors_headers_for_request(request: Request) -> dict[str, str]:
    origin = request.headers.get("origin")
    if not origin:
        return {}
    allowed = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
    # Only allow dev localhost regex in development
    is_dev_origin = (
        settings.environment == "development"
        and _LOCAL_DEV_ORIGIN.match(origin)
    )
    is_tenant_origin = bool(_ROOT_DOMAIN_ORIGIN and _ROOT_DOMAIN_ORIGIN.match(origin))
    if origin in allowed or is_dev_origin or is_tenant_origin:
        return {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Credentials": "true",
        }
    return {}


def _seed_demo_users() -> None:
    """Seed demo users only in development mode."""
    if settings.environment != "development":
        _log.info("Skipping demo user seed in non-development environment")
        return
    with SessionLocal() as db:
        commit_demo_staff_users(db)


def _ensure_default_email_templates() -> None:
    with SessionLocal() as db:
        email_template_crud.ensure_default_email_templates(db)


@asynccontextmanager
async def lifespan(app: FastAPI):
    worker_task: asyncio.Task | None = None
    if not settings.testing:
        _log.info(f"Starting up in {settings.environment} environment")
        ensure_schema_patches()
        ensure_shipment_schema_patches()
        bootstrap(migration_engine)
        # Multi-tenancy: the default workspace must exist before seeding
        # tenant-scoped rows (demo staff users, default email templates).
        from app.services.tenant_provision import ensure_default_tenant
        from app.tenant_context import (
            DEFAULT_TENANT_ID,
            clear_tenant_context,
            set_tenant_context,
        )

        with SessionLocal() as db:
            ensure_default_tenant(db)
        set_tenant_context(tenant_id=DEFAULT_TENANT_ID)
        try:
            _seed_demo_users()
            _ensure_default_email_templates()
        finally:
            clear_tenant_context()
        if settings.report_mv_refresh_on_startup:
            try:
                ensure_report_materialized_views(migration_engine)
            except Exception:
                _log.warning("report MV ensure on startup failed", exc_info=True)
        from app.bulk_import.worker import bulk_import_worker_loop

        if settings.bulk_import_worker_enabled:
            worker_task = asyncio.create_task(bulk_import_worker_loop(use_worker_pool=False))
        # Webhook delivery worker (thread — sync httpx)
        import threading
        from app.services.webhooks import webhook_worker_loop

        wh_stop = threading.Event()
        wh_thread = threading.Thread(
            target=webhook_worker_loop, args=(wh_stop,), name="webhook-worker", daemon=True
        )
        wh_thread.start()
        app.state.webhook_stop = wh_stop

        from app.services.accounting_sync import accounting_worker_loop

        acct_stop = threading.Event()
        acct_thread = threading.Thread(
            target=accounting_worker_loop, args=(acct_stop,), name="accounting-worker", daemon=True
        )
        acct_thread.start()
        app.state.accounting_stop = acct_stop
    try:
        yield
    finally:
        stop = getattr(app.state, "webhook_stop", None)
        if stop is not None:
            stop.set()
        acct_stop = getattr(app.state, "accounting_stop", None)
        if acct_stop is not None:
            acct_stop.set()
        if worker_task:
            worker_task.cancel()
            try:
                await worker_task
            except asyncio.CancelledError:
                pass
        _log.info("Shutting down")


_is_production = settings.environment == "production"
app = FastAPI(
    title=settings.app_name,
    lifespan=lifespan,
    docs_url=None if _is_production else "/docs",
    redoc_url=None if _is_production else "/redoc",
    openapi_url=None if _is_production else "/openapi.json",
)

app.state.limiter = limiter

# Security & compression middleware (order matters — last added runs first)
app.add_middleware(InputValidationMiddleware)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(CSRFProtectionMiddleware)
app.add_middleware(RequestLoggingMiddleware)
app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(SlowAPIMiddleware)
# Tenant resolution — added last among custom middleware so it runs first
# (host / X-Tenant-Slug is resolved before CSRF and route handlers).
app.add_middleware(TenantMiddleware)

# CORS middleware
cors_origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]

# Build an origin regex: dev localhost (any port) + wildcard subdomains of ROOT_DOMAIN.
_origin_regex_parts: list[str] = []
if settings.environment == "development":
    _origin_regex_parts.append(r"https?://(localhost|127\.0\.0\.1)(:\d+)?")
_root_domain = (settings.root_domain or "").strip().lstrip(".").lower()
if _root_domain:
    _root_escaped = re.escape(_root_domain)
    # apex + any single-label subdomain (tenant workspaces): https://{slug}.{root}
    _scheme = "https?" if settings.environment == "development" else "https"
    _origin_regex_parts.append(rf"{_scheme}://([a-z0-9-]+\.)?{_root_escaped}(:\d+)?")
allow_origin_regex = ("^(" + "|".join(_origin_regex_parts) + ")$") if _origin_regex_parts else None

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_origin_regex=allow_origin_regex,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException) -> JSONResponse:
    headers = {**_cors_headers_for_request(request)}
    headers.update(get_security_headers())
    if exc.headers:
        headers.update(exc.headers)
    return JSONResponse(
        status_code=exc.status_code, content={"detail": exc.detail}, headers=headers
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    headers = {**_cors_headers_for_request(request)}
    headers.update(get_security_headers())
    return JSONResponse(
        status_code=422,
        content={"detail": exc.errors()},
        headers=headers,
    )


@app.exception_handler(RateLimitExceeded)
async def rate_limit_handler(request: Request, exc: RateLimitExceeded) -> JSONResponse:
    headers = {**_cors_headers_for_request(request)}
    headers.update(get_security_headers())
    return JSONResponse(
        status_code=429,
        content={"detail": "Rate limit exceeded. Please try again later."},
        headers=headers,
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    _log.exception("Unhandled exception")
    headers = {**_cors_headers_for_request(request)}
    headers.update(get_security_headers())
    if settings.debug or settings.environment == "development":
        detail = str(exc) or type(exc).__name__
    else:
        detail = "Internal server error"
    return JSONResponse(
        status_code=500,
        content={"detail": detail},
        headers=headers,
    )


app.include_router(api_router, prefix="/api")
app.include_router(public_router, prefix="/api/public")


@app.get("/")
def root():
    body: dict[str, str] = {
        "service": settings.app_name,
        "health": "/api/health",
        "ready": "/api/health/ready",
    }
    if not _is_production:
        body["docs"] = "/docs"
        body["environment"] = settings.environment
    return body
