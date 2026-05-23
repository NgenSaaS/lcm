"""Shared query parameters for paginated list endpoints."""
from __future__ import annotations

from fastapi import HTTPException, Query, status

from app.crud.pagination import DEFAULT_LIST_LIMIT, PaginatedList


def list_pagination_params(
    limit: int = Query(DEFAULT_LIST_LIMIT, ge=1, le=500),
    offset: int = Query(0, ge=0),
    cursor: str | None = Query(
        None,
        max_length=512,
        description="Keyset cursor from prior page (nextCursor). Preferred for deep pages.",
    ),
) -> tuple[int, int, str | None]:
    return limit, offset, cursor


def run_list_page(fn) -> PaginatedList:
    try:
        return fn()
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)) from e
