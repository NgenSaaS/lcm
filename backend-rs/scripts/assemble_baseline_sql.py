"""Assemble baseline_033.sql from Docker pg_dump schema + lk_* data dumps."""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCHEMA = ROOT / "backend-rs" / "schema"
RAW = SCHEMA / "baseline_033.raw.sql"
DATA = SCHEMA / "baseline_033.data.sql"
OUT = SCHEMA / "baseline_033.sql"


def strip_dump_noise(text: str) -> str:
    lines_out: list[str] = []
    skip = False
    for line in text.splitlines():
        if line.startswith("\\restrict") or line.startswith("\\unrestrict"):
            continue
        if line.startswith("-- Dumped from") or line.startswith("-- Dumped by"):
            continue
        if line.startswith("-- PostgreSQL database dump"):
            continue
        # Skip alembic_version table / constraint blocks (comment-delimited sections).
        if re.match(r"^-- Name: alembic_version\b", line):
            skip = True
            continue
        if skip:
            if re.match(r"^-- Name: ", line) and "alembic_version" not in line:
                skip = False
            else:
                continue
        if "alembic_version" in line:
            continue
        lines_out.append(line)
    text = "\n".join(lines_out)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip() + "\n"


def main() -> None:
    if not RAW.exists():
        raise SystemExit(f"missing {RAW}")
    schema = strip_dump_noise(RAW.read_text(encoding="utf-8"))
    data = strip_dump_noise(DATA.read_text(encoding="utf-8")) if DATA.exists() else ""
    header = """-- Baseline CRM schema from live Alembic upgrade head + pg_dump (Docker).
-- Alembic head at generation: 035_contact_inquiries (freeze family baseline_033.sql).
-- Applied by: lcm-migrate bootstrap — only when public.users is missing.
-- Includes lk_* seed rows required by FKs. Additive DDL: backend-rs/migrations/.
-- Regenerate: restore backend/ from tag archive/python-backend, then Docker alembic +
--   pg_dump; see backend-rs/scripts/assemble_baseline_sql.py

"""
    body = header + "BEGIN;\n\n" + schema + "\n" + data + "\nCOMMIT;\n"
    if "CREATE TABLE public.users" not in body and "CREATE TABLE users" not in body:
        raise SystemExit("users table missing from assembled baseline")
    if "alembic_version" in body:
        raise SystemExit("alembic_version still present after strip")
    if "VALUES (NULL, NULL, NULL)" in body:
        raise SystemExit("NULL lookup inserts still present")
    if "INSERT INTO public.lk_service_type" not in body and "INSERT INTO lk_service_type" not in body:
        raise SystemExit("lk_service_type seed data missing")
    OUT.write_text(body, encoding="utf-8", newline="\n")
    RAW.unlink(missing_ok=True)
    DATA.unlink(missing_ok=True)
    print(f"wrote {OUT} bytes={len(body)}")


if __name__ == "__main__":
    main()
