"""Shared list pagination helpers — O(1) count + bounded page reads for large tables."""
from __future__ import annotations

from typing import Any, TypedDict

# Hard cap per request; clients may page through millions of rows without loading all at once.
DEFAULT_LIST_LIMIT = 100
MAX_LIST_LIMIT = 500


class PaginatedList(TypedDict, total=False):
    items: list[dict[str, Any]]
    total: int
    limit: int
    offset: int
    hasMore: bool
    nextCursor: str | None


def clamp_limit(limit: int | None) -> int:
    if limit is None:
        return DEFAULT_LIST_LIMIT
    return max(1, min(int(limit), MAX_LIST_LIMIT))


def clamp_offset(offset: int | None) -> int:
    if offset is None:
        return 0
    return max(0, int(offset))
