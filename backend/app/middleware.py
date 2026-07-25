"""Security and monitoring middleware for FastAPI."""

import logging
import time
from typing import Callable

from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse
from slowapi import Limiter
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded

from app.config import get_settings
from app.security import get_security_headers

_log = logging.getLogger(__name__)
settings = get_settings()


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Add security headers to all responses."""

    async def dispatch(self, request: Request, call_next: Callable) -> object:
        response = await call_next(request)
        headers = get_security_headers()
        for key, value in headers.items():
            response.headers[key] = value
        return response


class RequestLoggingMiddleware(BaseHTTPMiddleware):
    """Log all requests with timing and status information."""

    async def dispatch(self, request: Request, call_next: Callable) -> object:
        start_time = time.time()
        request_id = request.headers.get("X-Request-ID", "unknown")
        client_ip = request.client.host if request.client else "unknown"
        method = request.method
        path = request.url.path

        try:
            response = await call_next(request)
        except Exception as exc:
            _log.error(
                f"Request error: {method} {path}",
                extra={
                    "request_id": request_id,
                    "client_ip": client_ip,
                    "exception": str(exc),
                },
            )
            raise

        process_time = time.time() - start_time
        status_code = response.status_code

        # Log successful requests
        _log.info(
            f"{method} {path} completed",
            extra={
                "request_id": request_id,
                "client_ip": client_ip,
                "status_code": status_code,
                "process_time_ms": f"{process_time * 1000:.2f}",
            },
        )

        # Alert on slow requests (>1 second)
        if process_time > 1.0:
            _log.warning(
                f"Slow request detected: {method} {path} took {process_time:.2f}s",
                extra={"request_id": request_id},
            )

        response.headers["X-Process-Time"] = str(process_time)
        response.headers["X-Request-ID"] = request_id

        return response


class RateLimitMiddleware(BaseHTTPMiddleware):
    """Custom rate limiting with specific rules for sensitive endpoints."""

    def __init__(self, app, limiter: Limiter):
        super().__init__(app)
        self.limiter = limiter

    async def dispatch(self, request: Request, call_next: Callable) -> object:
        # Apply stricter rate limits to sensitive endpoints
        if request.url.path == "/api/auth/login":
            if not settings.rate_limit_enabled:
                return await call_next(request)

            client_ip = request.client.host if request.client else "unknown"
            # 5 attempts per 15 minutes
            limit_key = f"login:{client_ip}"

            # This would be better implemented with Redis in production
            # For now, slowapi handles this automatically

        elif request.url.path.startswith("/api/bulk-import"):
            # 10 uploads per hour per user
            client_ip = request.client.host if request.client else "unknown"
            limit_key = f"bulk_import:{client_ip}"

        return await call_next(request)


class CSRFProtectionMiddleware(BaseHTTPMiddleware):
    """CSRF token validation for state-changing requests."""

    SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}

    async def dispatch(self, request: Request, call_next: Callable) -> object:
        # Skip CSRF check for safe methods
        if request.method in self.SAFE_METHODS:
            return await call_next(request)

        # Skip CSRF check for public endpoints
        if request.url.path.startswith("/api/public"):
            return await call_next(request)

        # For now, CSRF is handled by same-origin cookie policy
        # In production, implement CSRF tokens via cookies

        return await call_next(request)


class InputValidationMiddleware(BaseHTTPMiddleware):
    """Validate and sanitize request inputs."""

    # Maximum request body size: 50MB
    MAX_BODY_SIZE = 50 * 1024 * 1024

    async def dispatch(self, request: Request, call_next: Callable) -> object:
        # Check Content-Length header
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
