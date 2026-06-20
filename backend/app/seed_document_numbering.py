"""Load document numbering from Settings (server) for CLI demo seeds."""
from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from sqlalchemy.orm import Session

from app.crud.settings import get_document_numbering_settings


def _pick(d: dict[str, Any], *keys: str) -> Any:
    for k in keys:
        if k in d and d[k] is not None:
            return d[k]
    return None


def parse_document_numbering_payload(raw: dict[str, Any]) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    """
    Accept shapes from Settings UI, Zustand persist export, or a minimal override file.

    Supported top-level keys (camelCase or snake_case):
    - codeConventions / code_conventions
    - codeCounters / code_counters
    - state.codeConventions (persist export)
    """
    if not raw:
        return None, None

    state = raw.get("state")
    if isinstance(state, dict):
        conv = _pick(state, "codeConventions", "code_conventions")
        counters = _pick(state, "codeCounters", "code_counters")
        if conv is not None or counters is not None:
            return (
                conv if isinstance(conv, dict) else None,
                counters if isinstance(counters, dict) else None,
            )

    conv = _pick(raw, "codeConventions", "code_conventions")
    counters = _pick(raw, "codeCounters", "code_counters")
    return (
        conv if isinstance(conv, dict) else None,
        counters if isinstance(counters, dict) else None,
    )


def _load_from_file(conventions_file: str | os.PathLike[str] | None) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    path_str = conventions_file or os.environ.get("DEMO_CODE_CONVENTIONS_FILE")
    if not path_str:
        return None, None
    path = Path(path_str)
    if not path.is_file():
        return None, None
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None, None
    if not isinstance(raw, dict):
        return None, None
    return parse_document_numbering_payload(raw)


def load_seed_document_numbering(
    db: Session | None = None,
    *,
    conventions_file: str | os.PathLike[str] | None = None,
) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    """
    Resolve document numbering for terminal seeds.

    Priority:
    1. Explicit ``--conventions-file`` / ``DEMO_CODE_CONVENTIONS_FILE`` (override)
    2. Settings → Document numbering stored on ``ui_settings`` (same as the web UI)
    """
    file_conv, file_counters = _load_from_file(conventions_file)
    if file_conv is not None or file_counters is not None:
        return file_conv, file_counters

    if db is not None:
        stored = get_document_numbering_settings(db)
        return stored.get("codeConventions"), stored.get("codeCounters")

    return None, None


def resolve_seed_document_numbering(
    db: Session,
    *,
    code_conventions: dict[str, Any] | None = None,
    code_counters: dict[str, Any] | None = None,
    conventions_file: str | os.PathLike[str] | None = None,
) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    """Explicit API/CLI args win; else Settings document numbering from the database."""
    if code_conventions is not None or code_counters is not None:
        return code_conventions, code_counters
    return load_seed_document_numbering(db, conventions_file=conventions_file)
