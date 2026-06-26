"""Generate sample bulk-import Excel workbooks under docs/samples/bulk-import/."""
from __future__ import annotations

import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Font

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

from app.bulk_import.definitions import get_field_specs  # noqa: E402
OUT_DIR = ROOT / "docs" / "samples" / "bulk-import"


def _write_data_sheet(entity_type: str, rows: list[list]) -> Workbook:
    specs = get_field_specs(entity_type)  # type: ignore[arg-type]
    headers = [s.name for s in specs]
    wb = Workbook()
    ws = wb.active
    ws.title = "Data"
    ws.append(headers)
    for cell in ws[1]:
        cell.font = Font(bold=True)
    for row in rows:
        padded = row + [""] * (len(headers) - len(row))
        ws.append(padded[: len(headers)])
    return wb


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    files = {
        "bulk_import_sample_clients.xlsx": _write_data_sheet(
            "clients",
            [
                [
                    "",
                    "Bulk Import Co A",
                    "bulk-a-import@test.com",
                    "+1-555-0101",
                    "Bulk Import Co A Ltd",
                    "Active",
                    "100 Harbor Rd",
                    "Los Angeles",
                    "CA",
                    "US",
                ],
                [
                    "",
                    "Bulk Import Co B",
                    "bulk-b-import@test.com",
                    "+1-555-0102",
                    "Bulk Import Co B Inc",
                    "Active",
                    "22 Dock St",
                    "Rotterdam",
                    "ZH",
                    "NL",
                ],
            ],
        ),
        "bulk_import_sample_enquiries.xlsx": _write_data_sheet(
            "enquiries",
            [
                [
                    "bulk-a-import@test.com",
                    "",
                    "2026-06-01",
                    "sea_import",
                    "sea",
                    "import",
                    "FCL",
                    "",
                    "New",
                    "Normal",
                    "website",
                    "Electronics — laptop parts",
                    "20 cartons laptop batteries",
                    "",
                    "general",
                    "cartons",
                    20,
                    500,
                    12,
                    "CN",
                    "",
                    "Shanghai",
                    "CNSHA",
                    "",
                    "door",
                    "US",
                    "CA",
                    "Los Angeles",
                    "USLAX",
                    "",
                    "door",
                    4500,
                    "USD",
                    "Bulk import test",
                ],
                [
                    "bulk-b-import@test.com",
                    "",
                    "2026-06-02",
                    "road_import",
                    "road",
                    "import",
                    "",
                    "",
                    "New",
                    "Low",
                    "email",
                    "General cargo — furniture",
                    "15 pallets office chairs",
                ],
            ],
        ),
        # enquiryRef / quoteRef / invoiceRef filled after prior imports — use output ENQ-/Q-/INV- codes
        "bulk_import_sample_quotations.xlsx": _write_data_sheet(
            "quotations",
            [
                ["<ENQ-from-step-2>", "", "bulk-a-import@test.com", "Ocean freight", 1, 4500, "USD", "Draft", 0],
            ],
        ),
        "bulk_import_sample_invoices.xlsx": _write_data_sheet(
            "invoices",
            [
                [
                    "<Q-from-step-3>",
                    "bulk-a-import@test.com",
                    "",
                    "100 Harbor Rd, Los Angeles, CA, US",
                    "Ocean freight line",
                    1,
                    4500,
                    "Pending",
                    "USD",
                    "",
                    "",
                    0,
                ],
            ],
        ),
        "bulk_import_sample_bl.xlsx": _write_data_sheet(
            "bl",
            [
                ["<INV-from-step-4>", "", "", "to_be_picked_up", "Port of Los Angeles", 33.7405, -118.272],
            ],
        ),
    }

    for name, wb in files.items():
        path = OUT_DIR / name
        wb.save(path)
        print(f"Wrote {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
