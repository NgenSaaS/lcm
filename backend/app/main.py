import asyncio
import logging
import re
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from app.api import api_router, public_router
from app.config import get_settings
from app.database import (
    SessionLocal,
    engine,
    ensure_schema_patches,
    ensure_shipment_schema_patches,
    migration_engine,
)
from app.services.report_views import ensure_report_materialized_views
from app.bootstrap_db import bootstrap
from app.crud import email_template as email_template_crud
from app.demo_users import commit_demo_staff_users
from app.middleware.security_headers import SecurityHeadersMiddleware

settings = get_settings()
_log = logging.getLogger(__name__)

# Local dev: any port on localhost / 127.0.0.1 (Vite etc.) â€” pairs with CORSMiddleware regex below.
_LOCAL_DEV_ORIGIN = re.compile(r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$")


def _cors_headers_for_request(request: Request) -> dict[str, str]:
    origin = request.headers.get("origin")
    if not origin:
        return {}
    allowed = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
    if origin in allowed or _LOCAL_DEV_ORIGIN.match(origin):
        return {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Credentials": "true",
        }
    return {}


def _seed_demo_users() -> None:
    if not get_settings().seed_demo_staff_users:
        return
    with SessionLocal() as db:
        commit_demo_staff_users(db)


def _ensure_default_email_templates() -> None:
    with SessionLocal() as db:
        email_template_crud.ensure_default_email_templates(db)


_WEAK_JWT_SECRETS = frozenset(
    {
        "change-me-in-production-use-openssl-rand",
        "dev-only-change-in-production",
        "replace-with-openssl-rand-hex-32",
    }
)


def _warn_production_security() -> None:
    s = get_settings()
    if s.testing:
        return
    if s.jwt_secret.strip() in _WEAK_JWT_SECRETS:
        _log.warning(
            "JWT_SECRET is a placeholder â€” generate one with: openssl rand -hex 32"
        )
    if s.auth_allow_email_only:
        _log.warning(
            "AUTH_ALLOW_EMAIL_ONLY is enabled â€” passwordless demo login is active; disable for production"
        )


@asynccontextmanager
async def lifespan(app: FastAPI):
    worker_task: asyncio.Task | None = None
    if not get_settings().testing:
        ensure_schema_patches()
        ensure_shipment_schema_patches()
        bootstrap(migration_engine)
        _seed_demo_users()
        _ensure_default_email_templates()
        _warn_production_security()
        if get_settings().report_mv_refresh_on_startup:
            try:
                ensure_report_materialized_views(migration_engine)
            except Exception:
                _log.warning("report MV ensure on startup failed", exc_info=True)
        from app.bulk_import.worker import bulk_import_worker_loop

        if get_settings().bulk_import_worker_enabled:
            worker_task = asyncio.create_task(bulk_import_worker_loop(use_worker_pool=False))
    try:
        yield
    finally:
        if worker_task:
            worker_task.cancel()
            try:
                await worker_task
            except asyncio.CancelledError:
                pass


app = FastAPI(
    title=settings.app_name,
    lifespan=lifespan,
    docs_url="/docs" if settings.openapi_docs_enabled else None,
    redoc_url="/redoc" if settings.openapi_docs_enabled else None,
    openapi_url="/openapi.json" if settings.openapi_docs_enabled else None,
)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException) -> JSONResponse:
    headers = {**_cors_headers_for_request(request)}
    if exc.headers:
        headers.update(exc.headers)
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail}, headers=headers)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={"detail": exc.errors()},
        headers=_cors_headers_for_request(request),
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    _log.exception("Unhandled exception")
    detail = str(exc) if settings.debug else "Internal server error"
    return JSONResponse(
        status_code=500,
        content={"detail": detail},
        headers=_cors_headers_for_request(request),
    )


app.include_router(api_router, prefix="/api")
app.include_router(public_router, prefix="/api/public")


@app.get("/")
def root():
    payload = {"service": settings.app_name, "health": "/api/health"}
    if settings.openapi_docs_enabled:
        payload["docs"] = "/docs"
    return payload

