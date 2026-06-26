"""Per-job import context shared across rows in one bulk upload."""
from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.business_code import CodeAllocator
from app.bulk_import.codes import build_allocator


@dataclass
class ImportContext:
    db: Session
    allocator: CodeAllocator


def make_import_context(db: Session) -> ImportContext:
    return ImportContext(db=db, allocator=build_allocator(db))
