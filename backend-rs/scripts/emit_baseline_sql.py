"""Deprecated: Alembic `upgrade head --sql` emits NULL lookup binds — do not use.

Use Docker live dump instead:
  git checkout archive/python-backend -- backend
  bash backend-rs/scripts/generate-baseline-schema.sh
  git rm -rf backend
"""
from __future__ import annotations

import sys


def main() -> int:
    print(
        "ERROR: offline Alembic SQL is unsafe (lookup INSERTs become NULL).\n"
        "Use: bash backend-rs/scripts/generate-baseline-schema.sh (requires Docker + backend/).",
        file=sys.stderr,
    )
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
