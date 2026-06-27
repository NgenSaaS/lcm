"""Human-visible document codes (enquiry / quotation / invoice) — mirrors ``src/services/businessCodeGenerator.js``."""
from __future__ import annotations

import copy
import re
from datetime import date
from typing import Any, Literal

ModuleKey = Literal["client", "enquiry", "quotation", "invoice", "bl"]

_MODULE_PREFIX = {
    "client": "CLI",
    "enquiry": "ENQ",
    "quotation": "Q",
    "invoice": "INV",
    "bl": "BL",
}

_ALLOWED_DATE_PATTERNS = frozenset(
    {"MM/YYYY", "DD/YYYY", "DD/MM/YYYY", "YYYY-MM", "YYYY"}
)

_DEFAULT_BY_MODULE: dict[str, dict[str, Any]] = {
    "client": {
        "prefix": "CLI",
        "suffix": "",
        "digits": 6,
        "appendDate": True,
        "datePattern": "MM/YYYY",
        "separator": "-",
    },
    "enquiry": {
        "prefix": "ENQ",
        "suffix": "",
        "digits": 6,
        "appendDate": True,
        "datePattern": "MM/YYYY",
        "separator": "-",
    },
    "quotation": {
        "prefix": "Q",
        "suffix": "",
        "digits": 6,
        "appendDate": True,
        "datePattern": "MM/YYYY",
        "separator": "-",
    },
    "invoice": {
        "prefix": "INV",
        "suffix": "",
        "digits": 6,
        "appendDate": True,
        "datePattern": "MM/YYYY",
        "separator": "-",
    },
    "bl": {
        "prefix": "BL",
        "suffix": "",
        "digits": 6,
        "appendDate": True,
        "datePattern": "MM/YYYY",
        "separator": "-",
    },
}


def default_code_conventions() -> dict[str, dict[str, Any]]:
    return copy.deepcopy(_DEFAULT_BY_MODULE)


def normalize_module_convention(raw: dict[str, Any] | None, module_key: str) -> dict[str, Any]:
    d = _DEFAULT_BY_MODULE[module_key]
    r = raw or {}
    sep = str(r.get("separator", d["separator"]))[:3]
    pattern = r.get("datePattern", d["datePattern"])
    if pattern not in _ALLOWED_DATE_PATTERNS:
        pattern = d["datePattern"]
    digits = int(r.get("digits", d["digits"]) or d["digits"])
    digits = max(1, min(12, digits))
    append = r.get("appendDate")
    if append is None:
        append = d["appendDate"]
    return {
        "prefix": str(r.get("prefix", d["prefix"])),
        "suffix": str(r.get("suffix", d["suffix"])),
        "digits": digits,
        "appendDate": append is not False,
        "datePattern": pattern,
        "separator": sep or "-",
    }


def merge_code_conventions(overrides: dict[str, Any] | None) -> dict[str, dict[str, Any]]:
    base = default_code_conventions()
    if not overrides:
        return base
    for key in ("client", "enquiry", "quotation", "invoice", "bl"):
        raw = overrides.get(key)
        if isinstance(raw, dict):
            base[key] = normalize_module_convention(raw, key)
    return base


def format_date_segment(d: date, pattern: str) -> str:
    dd = f"{d.day:02d}"
    mm = f"{d.month:02d}"
    yyyy = str(d.year)
    if pattern == "DD/MM/YYYY":
        return f"{dd}/{mm}/{yyyy}"
    if pattern == "MM/YYYY":
        return f"{mm}/{yyyy}"
    if pattern == "DD/YYYY":
        return f"{dd}/{yyyy}"
    if pattern == "YYYY-MM":
        return f"{yyyy}-{mm}"
    if pattern == "YYYY":
        return yyyy
    return f"{mm}/{yyyy}"


def format_business_code(
    module_key: str,
    sequence: int,
    all_conventions: dict[str, dict[str, Any]] | None,
    *,
    on_date: date | None = None,
) -> str:
    conv = normalize_module_convention(
        (all_conventions or {}).get(module_key) if all_conventions else None,
        module_key,
    )
    seq = max(1, int(sequence))
    padded = str(seq).zfill(conv["digits"])
    sep = conv["separator"] or "-"
    parts: list[str] = []
    pfx = conv["prefix"].strip()
    if pfx:
        parts.append(pfx)
    parts.append(padded)
    if conv["appendDate"]:
        d = on_date or date.today()
        parts.append(format_date_segment(d, conv["datePattern"]))
    sfx = conv["suffix"].strip()
    if sfx:
        parts.append(sfx)
    return sep.join(parts)


def parse_code_sequence(code: str | None, module_key: str) -> int:
    """Extract numeric sequence from a business code such as ``ENQ-000042-06/2026``."""
    if not code or not str(code).strip():
        return 0
    prefix = _MODULE_PREFIX.get(module_key, "")
    c = str(code).strip()
    if prefix and not c.upper().startswith(prefix.upper()):
        return 0
    rest = c[len(prefix) :] if prefix else c
    rest = rest.lstrip("-_")
    m = re.match(r"^(\d+)", rest)
    return int(m.group(1)) if m else 0


def normalize_code_counters(raw: dict[str, Any] | None) -> dict[str, int]:
    out = {"client": 0, "enquiry": 0, "quotation": 0, "invoice": 0, "bl": 0}
    if not raw:
        return out
    for k in out:
        try:
            v = raw.get(k)
            if v is not None:
                out[k] = max(0, int(v))
        except (TypeError, ValueError):
            pass
    return out


class CodeAllocator:
    """Consumes sequences like the frontend store (last-used counter, next code uses last+1)."""

    __slots__ = ("_conv", "_last")

    def __init__(self, conventions: dict[str, dict[str, Any]], last_by_module: dict[str, int]) -> None:
        self._conv = conventions
        self._last = dict(last_by_module)

    @classmethod
    def from_settings(
        cls,
        code_conventions: dict[str, Any] | None,
        code_counters: dict[str, Any] | None,
    ) -> CodeAllocator:
        conv = merge_code_conventions(code_conventions)
        last = normalize_code_counters(code_counters)
        return cls(conv, last)

    def allocate(self, module_key: str, *, on_date: date | None = None) -> str:
        cur = int(self._last.get(module_key, 0))
        nxt = cur + 1
        self._last[module_key] = nxt
        return format_business_code(module_key, nxt, self._conv, on_date=on_date)

    def note_existing_code(self, module_key: str, code: str | None) -> None:
        """Raise the in-memory counter when a row supplies an existing-style business code."""
        seq = parse_code_sequence(code, module_key)
        if seq > int(self._last.get(module_key, 0)):
            self._last[module_key] = seq
