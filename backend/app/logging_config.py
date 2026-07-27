"""Structured logging configuration for production."""

from __future__ import annotations

import json
import logging
import logging.config
from pathlib import Path

from app.config import get_settings

settings = get_settings()

_LOG_DIR = Path("/var/log/lcm")
_LOG_FILE = _LOG_DIR / "api.log"


class JSONFormatter(logging.Formatter):
    """Format logs as JSON for structured logging."""

    def format(self, record: logging.LogRecord) -> str:
        log_data = {
            "timestamp": self.formatTime(record),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }

        # Add extra fields if present
        if hasattr(record, "request_id"):
            log_data["request_id"] = record.request_id
        if hasattr(record, "client_ip"):
            log_data["client_ip"] = record.client_ip
        if hasattr(record, "status_code"):
            log_data["status_code"] = record.status_code
        if hasattr(record, "process_time_ms"):
            log_data["process_time_ms"] = record.process_time_ms

        # Add exception info if present
        if record.exc_info:
            log_data["exception"] = self.formatException(record.exc_info)

        return json.dumps(log_data)


def setup_logging() -> None:
    """Configure logging for the application.

    File handlers are only registered in production. dictConfig instantiates
    every handler in the config, so including a file path that does not exist
    would crash local/dev containers even when the handler is unused.
    """
    is_prod = settings.environment == "production"
    handlers: dict[str, dict] = {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "json" if is_prod else "default",
        },
    }
    app_handlers = ["console"]
    if is_prod:
        try:
            _LOG_DIR.mkdir(parents=True, exist_ok=True)
            log_file = _LOG_FILE
        except OSError:
            # Non-root images without a pre-created /var/log/lcm (local prod posture).
            fallback = Path("/app/logs")
            fallback.mkdir(parents=True, exist_ok=True)
            log_file = fallback / "api.log"
        handlers["file"] = {
            "class": "logging.handlers.RotatingFileHandler",
            "filename": str(log_file),
            "maxBytes": 10485760,  # 10MB
            "backupCount": 10,
            "formatter": "json",
        }
        app_handlers = ["console", "file"]

    logging.config.dictConfig(
        {
            "version": 1,
            "disable_existing_loggers": False,
            "formatters": {
                "default": {
                    "format": "%(asctime)s - %(name)s - %(levelname)s - %(message)s",
                },
                "json": {
                    "()": "app.logging_config.JSONFormatter",
                },
            },
            "handlers": handlers,
            "loggers": {
                "app": {
                    "handlers": app_handlers,
                    "level": settings.log_level,
                    "propagate": False,
                },
                "uvicorn": {
                    "handlers": ["console"],
                    "level": "INFO",
                    "propagate": False,
                },
            },
        }
    )
