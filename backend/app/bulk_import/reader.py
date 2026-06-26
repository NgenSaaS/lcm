"""Read uploaded Excel workbooks into row dicts."""
from __future__ import annotations

from pathlib import Path
from typing import Any

from openpyxl import load_workbook

from app.bulk_import.definitions import EntityType, get_field_specs


def _cell_value(v: Any) -> Any:
    if v is None:
        return None
    if isinstance(v, str):
        s = v.strip()
        return s if s else None
    return v


def read_data_rows(path: str | Path, entity_type: EntityType) -> list[dict[str, Any]]:
    specs = get_field_specs(entity_type)

    wb = load_workbook(path, read_only=True, data_only=True)
    if "Data" not in wb.sheetnames:
        raise ValueError('Workbook must contain a sheet named "Data"')
    ws = wb["Data"]
    rows_iter = ws.iter_rows(values_only=True)
    header_row = next(rows_iter, None)
    if not header_row:
        return []

    headers: list[str] = []
    for i, h in enumerate(header_row):
        if h is None or str(h).strip() == "":
            continue
        headers.append(str(h).strip())

    if not headers:
        raise ValueError("Data sheet header row is empty")

    # Allow subset / reorder but warn on unknown columns via ignored keys
    out: list[dict[str, Any]] = []
    for row_num, row in enumerate(rows_iter, start=2):
        if row is None or all(_cell_value(c) is None for c in row):
            continue
        data: dict[str, Any] = {"__rowNumber": row_num}
        empty = True
        for idx, key in enumerate(headers):
            if idx >= len(row):
                break
            val = _cell_value(row[idx])
            if val is not None:
                empty = False
            data[key] = val
        if empty:
            continue
        out.append(data)

    wb.close()

    # Validate required headers present
    required = [s.name for s in specs if s.required]
    missing = [h for h in required if h not in headers]
    if missing:
        raise ValueError(f"Data sheet missing required columns: {', '.join(missing)}")

    if entity_type == "bl":
        ref_cols = {"invoiceRef", "quoteRef", "invoiceId"}
        if not ref_cols.intersection(headers):
            raise ValueError('BL import requires an "invoiceRef" and/or "quoteRef" column')

    return out
