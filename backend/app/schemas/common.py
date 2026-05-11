"""Shared Pydantic helpers for the strict per-entity schemas."""
from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Any

from pydantic import BaseModel, BeforeValidator, ConfigDict
from pydantic.alias_generators import to_camel


def _coerce_yes_no_bool(v: Any) -> Any:
    if isinstance(v, bool) or v is None:
        return v
    if isinstance(v, str):
        s = v.strip().lower()
        if s in ("yes", "true", "1", "y"):
            return True
        if s in ("no", "false", "0", "n", ""):
            return False
    return v


def _empty_to_none(v: Any) -> Any:
    if isinstance(v, str) and v.strip() == "":
        return None
    return v


def _empty_to_none_int(v: Any) -> Any:
    v = _empty_to_none(v)
    if v is None:
        return None
    if isinstance(v, str):
        try:
            return int(float(v))
        except ValueError:
            return v
    return v


def _empty_to_none_float(v: Any) -> Any:
    v = _empty_to_none(v)
    if v is None:
        return None
    if isinstance(v, str):
        try:
            return float(v)
        except ValueError:
            return v
    return v


def _empty_to_none_date(v: Any) -> Any:
    v = _empty_to_none(v)
    return v


def _empty_to_none_datetime(v: Any) -> Any:
    v = _empty_to_none(v)
    if v is None:
        return None
    if isinstance(v, datetime):
        return v
    if isinstance(v, str):
        s = v.strip()
        if not s:
            return None
        if "T" in s and len(s) == 16 and s.count(":") == 1:
            s = s + ":00"
        if s.endswith("Z") and "T" in s:
            s = s.replace("Z", "+00:00", 1)
        try:
            return datetime.fromisoformat(s)
        except Exception:
            return s
    return v


YesNoBool = Annotated[bool, BeforeValidator(_coerce_yes_no_bool)]
"""Accept 'yes'/'no' (or true/false/1/0) — emits a Python bool."""

OptStr = Annotated[str | None, BeforeValidator(_empty_to_none)]
OptInt = Annotated[int | None, BeforeValidator(_empty_to_none_int)]
OptFloat = Annotated[float | None, BeforeValidator(_empty_to_none_float)]
OptDate = Annotated[date | None, BeforeValidator(_empty_to_none_date)]
OptDateTime = Annotated[datetime | None, BeforeValidator(_empty_to_none_datetime)]


class StrictCamelModel(BaseModel):
    """Base for write-side request schemas — accept/emit camelCase, reject unknowns."""

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="forbid",
        str_strip_whitespace=True,
    )
