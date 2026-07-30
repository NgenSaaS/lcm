"""Security and monitoring middleware for FastAPI."""

import logging
import re
import time
from typing import Callable

from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from app.config import get_settings
from app.security import constant_time_equal, extract_bearer_token, get_security_headers
from app.services.auth_cookies import ACCESS_COOKIE, CSRF_COOKIE

_log = logging.getLogger(__name__)
settings = get_settings()

_SENSITIVE_PATH = re.compile(r"/api/public/quotations/[^/]+/respond")


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: Callable) -> object:
        response = await call_next(request)
        headers = get_security_headers(path=request.url.path)
        for key, value in headers.items():
            response.headers[key] = value
        return response


class RequestLoggingMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: Callable) -> object:
        start_time = time.time()
        request_id = request.headers.get("X-Request-ID", "unknown")
        client_ip = request.client.host if request.client else "unknown"
        method = request.method
        path = request.url.path
        # Redact capability tokens in public respond paths
        log_path = path
        if _SENSITIVE_PATH.search(path):
            log_path = re.sub(
                r"(/api/public/quotations/[^/]+/respond/)[^/]+",
                r"\1[redacted]",
                path,
            )

        try:
            response = await call_next(request)
        except Exception as exc:
            _log.error(
                f"Request error: {method} {log_path}",
                extra={
                    "request_id": request_id,
                    "client_ip": client_ip,
                    "exception": str(exc),
                },
            )
            raise

        process_time = time.time() - start_time
        status_code = response.status_code

        _log.info(
            f"{method} {log_path} completed",
            extra={
                "request_id": request_id,
                "client_ip": client_ip,
                "status_code": status_code,
                "process_time_ms": f"{process_time * 1000:.2f}",
                "tenant_id": getattr(getattr(request.state, "tenant", None), "id", None),
                "tenant_slug": getattr(getattr(request.state, "tenant", None), "slug", None),
            },
        )

        if process_time > 1.0:
            _log.warning(
                f"Slow request detected: {method} {log_path} took {process_time:.2f}s",
                extra={"request_id": request_id},
            )

        response.headers["X-Process-Time"] = str(process_time)
        response.headers["X-Request-ID"] = request_id

        return response


class CSRFProtectionMiddleware(BaseHTTPMiddleware):
    """
    Double-submit CSRF for cookie-authenticated mutating requests.

    Bearer Authorization requests skip CSRF (API clients / tests).
    """

    SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})

    async def dispatch(self, request: Request, call_next: Callable) -> object:
        if request.method in self.SAFE_METHODS:
            return await call_next(request)
        if request.url.path.startswith("/api/public"):
            return await call_next(request)
        # Platform uses the same /api/auth/login (Host: platform.*) — already skipped here.
        if request.url.path in ("/api/auth/login", "/api/auth/refresh", "/api/app/invites/activate"):
            return await call_next(request)
        if request.url.path.startswith("/api/billing/webhooks/"):
            return await call_next(request)
        if request.url.path.startswith("/api/payments/webhooks/"):
            return await call_next(request)
        if request.url.path.startswith("/api/integrations/customs/webhooks/"):
            return await call_next(request)
        if request.url.path.startswith("/api/integrations/webhooks/"):
            return await call_next(request)
        if request.url.path.startswith("/api/integrations/accounting/webhooks/"):
            return await call_next(request)
        if request.url.path.startswith("/api/integrations/accounting/oauth/") and request.url.path.endswith(
            "/callback"
        ):
            return await call_next(request)
        if request.url.path.startswith("/api/auth/oidc/"):
            return await call_next(request)
        if request.url.path.startswith("/api/app/inbound/"):
            return await call_next(request)
        if request.url.path.startswith("/api/v1"):
            return await call_next(request)

        # Cookie session without Bearer → require CSRF header
        has_bearer = bool(extract_bearer_token(request))
        has_access_cookie = bool(request.cookies.get(ACCESS_COOKIE))
        if has_access_cookie and not has_bearer and settings.auth_cookie_enabled:
            header_name = settings.csrf_header_name
            csrf_header = request.headers.get(header_name) or request.headers.get(header_name.lower())
            csrf_cookie = request.cookies.get(CSRF_COOKIE)
            if not csrf_header or not csrf_cookie or not constant_time_equal(csrf_header, csrf_cookie):
                return JSONResponse(
                    status_code=403,
                    content={"detail": "CSRF validation failed"},
                )

        return await call_next(request)


class TenantMiddleware(BaseHTTPMiddleware):
    """Resolve SaaS tenant from Host (or X-Tenant-Slug in development) before handlers run."""

    SKIP_PREFIXES = (
        "/api/health",
        "/docs",
        "/redoc",
        "/openapi.json",
    )

    async def dispatch(self, request: Request, call_next: Callable) -> object:
        from app.database import SessionLocal
        from app.services.tenant_resolve import resolve_request_tenant
        from app.tenant_context import clear_tenant_context, set_tenant_context

        path = request.url.path
        if path == "/" or any(path.startswith(p) for p in self.SKIP_PREFIXES):
            clear_tenant_context()
            return await call_next(request)

        # Platform control-plane routes resolve without a CRM tenant
        if path.startswith("/api/platform"):
            set_tenant_context(platform=True)
            request.state.tenant = None
            try:
                return await call_next(request)
            finally:
                clear_tenant_context()

        db = SessionLocal()
        try:
            try:
                resolve_request_tenant(request, db)
            except Exception as exc:
                from fastapi import HTTPException

                if isinstance(exc, HTTPException):
                    return JSONResponse(
                        status_code=exc.status_code,
                        content={"detail": exc.detail},
                    )
                raise
            return await call_next(request)
        finally:
            db.close()
            clear_tenant_context()


class InputValidationMiddleware(BaseHTTPMiddleware):
    MAX_BODY_SIZE = 50 * 1024 * 1024

    async def dispatch(self, request: Request, call_next: Callable) -> object:
        content_length = request.headers.get("content-length")
        if content_length:
            try:
                size = int(content_length)
                if size > self.MAX_BODY_SIZE:
                    return JSONResponse(
                        status_code=413,
                        content={"detail": "Request payload too large"},
                    )
            except ValueError:
                pass

        return await call_next(request)
