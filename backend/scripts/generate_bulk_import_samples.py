"""Generate sample bulk-import Excel workbooks under docs/samples/bulk-import/."""
from __future__ import annotations

import sys
from datetime import date, timedelta
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Font

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

from app.bulk_import.definitions import get_field_specs  # noqa: E402

OUT_DIR = ROOT / "docs" / "samples" / "bulk-import"
RECORDS = 100

TEMPLATES = ("sea_import", "air_export", "road_import", "others", "sea_import")
SERVICE_TYPES = ("sea", "air", "road", "multimodal")
SHIPMENT_TYPES = ("import", "export", "domestic")
ENQUIRY_STATUSES = ("New", "In Progress", "Quoted", "Closed")
PRIORITIES = ("Low", "Normal", "High", "Critical")
SOURCES = ("website", "email", "call", "referral", "other")
CARGO = ("general", "fragile", "perishable", "dangerous")
PACKAGING = ("cartons", "pallets", "drums", "loose")
PICKUP_DELIVERY = ("door", "port")
CURRENCIES = ("USD", "EUR", "GBP", "INR")
QUOTE_STATUSES = ("Draft", "Sent", "Accepted", "Rejected")
PAYMENT_STATUSES = ("Pending", "Paid", "Overdue")
BL_STATUSES = ("to_be_picked_up", "loaded", "in_transit", "delivered", "delayed")
MODE_BY_SERVICE = {"sea": "FCL", "air": "Express", "road": "FTL", "multimodal": ""}
ORIGINS = (
    ("CN", "Shanghai", "CNSHA"),
    ("US", "Los Angeles", "USLAX"),
    ("IN", "Mumbai", "INBOM"),
    ("DE", "Hamburg", "DEHAM"),
    ("SG", "Singapore", "SGSIN"),
)
DESTS = (
    ("US", "Chicago", "USCHI"),
    ("NL", "Rotterdam", "NLRTM"),
    ("AE", "Dubai", "AEDXB"),
    ("GB", "London", "GBLON"),
    ("AU", "Sydney", "AUSYD"),
)


def _ref(prefix: str, index: int) -> str:
    return f"{prefix}-{index:03d}"


def _client_names(index: int) -> tuple[str, str | None]:
    """Return (clientName for most rows, companyName if trade/legal split applies)."""
    n = _ref("", index).lstrip("-")  # 001
    if index >= 86:
        trade = f"Trade Partner {n}"
        legal = f"Legal Entity {n} LLC"
        return trade, legal
    name = f"Sample Client {n}"
    return name, f"{name} Ltd"


def _client_lookup_name(index: int) -> str:
    """Name to use on downstream entity rows (tests companyName resolution for 86+)."""
    if index >= 86:
        return f"Legal Entity {_ref('', index).lstrip('-')} LLC"
    return f"Sample Client {_ref('', index).lstrip('-')}"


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
        padded = list(row) + [""] * (len(headers) - len(row))
        ws.append(padded[: len(headers)])
    return wb


def build_client_rows() -> list[list]:
    rows: list[list] = []
    industries = ("Logistics", "Manufacturing", "Retail", "Pharma", "Electronics")
    countries = ("US", "NL", "IN", "SG", "DE", "GB", "AE", "CN")
    for i in range(1, RECORDS + 1):
        n = _ref("", i).lstrip("-")
        client_name, company_name = _client_names(i)
        email = f"bulk-client-{n}@example.com"
        phone = f"+1-555-{1000 + i:04d}"
        status = "Inactive" if i % 10 == 0 else "Active"
        if i <= 85:
            oc, city, _ = ORIGINS[i % len(ORIGINS)]
            rows.append(
                [
                    client_name,
                    email,
                    phone,
                    company_name,
                    status,
                    f"{100 + i} Harbor Road",
                    city,
                    "",
                    countries[i % len(countries)],
                    f"GST-{9000 + i}",
                    industries[i % len(industries)],
                    f"Contact Person {n}",
                    f"Bulk import sample client {n}",
                ]
            )
        else:
            rows.append([client_name, email, phone, company_name, status])
    return rows


def build_enquiry_rows() -> list[list]:
    rows: list[list] = []
    base_date = date(2026, 1, 1)
    for i in range(1, RECORDS + 1):
        lookup = _client_lookup_name(i)
        enquiry_id = _ref("ENQ-SMP", i)
        inquiry_date = (base_date + timedelta(days=i)).isoformat()
        template = TEMPLATES[i % len(TEMPLATES)]
        service = SERVICE_TYPES[i % len(SERVICE_TYPES)]
        shipment = SHIPMENT_TYPES[i % len(SHIPMENT_TYPES)]
        mode = MODE_BY_SERVICE.get(service, "")
        oc, ocity, oport = ORIGINS[i % len(ORIGINS)]
        dc, dcity, dport = DESTS[i % len(DESTS)]
        rows.append(
            [
                lookup,
                enquiry_id,
                inquiry_date,
                template,
                service,
                shipment,
                mode,
                "FOB" if i % 2 == 0 else "CIF",
                ENQUIRY_STATUSES[i % len(ENQUIRY_STATUSES)],
                PRIORITIES[i % len(PRIORITIES)],
                SOURCES[i % len(SOURCES)],
                f"Commodity batch {i} — mixed freight goods",
                f"Primary line item {i} — standard shipment line",
                f"8471.{i % 100:02d}",
                CARGO[i % len(CARGO)],
                PACKAGING[i % len(PACKAGING)],
                10 + (i % 40),
                500 + i * 12.5,
                8 + (i % 15) * 0.5,
                oc,
                "",
                ocity,
                oport,
                f"Pickup yard {i}" if i % 3 == 0 else "",
                PICKUP_DELIVERY[i % 2],
                dc,
                "",
                dcity,
                dport,
                f"Delivery dock {i}" if i % 4 == 0 else "",
                PICKUP_DELIVERY[(i + 1) % 2],
                3000 + i * 47,
                CURRENCIES[i % len(CURRENCIES)],
                f"Enquiry remarks row {i}",
            ]
        )
    return rows


def build_enquiry_line_item_rows() -> list[list]:
    rows: list[list] = []
    for i in range(1, RECORDS + 1):
        rows.append(
            [
                _ref("ENQ-SMP", i),
                f"Additional pricing line {i} — customs / documentation",
                1 + (i % 5),
                "",
            ]
        )
    return rows


def build_quotation_rows() -> list[list]:
    rows: list[list] = []
    for i in range(1, RECORDS + 1):
        lookup = _client_lookup_name(i)
        enquiry_ref = _ref("ENQ-SMP", i)
        quote_id = _ref("Q-SMP", i)
        rows.append(
            [
                lookup,
                enquiry_ref,
                quote_id,
                f"Freight quote line {i}",
                1 + (i % 3),
                2500 + i * 35.5,
                CURRENCIES[i % len(CURRENCIES)],
                QUOTE_STATUSES[i % len(QUOTE_STATUSES)],
                100 if i % 7 == 0 else 0,
            ]
        )
    return rows


def build_invoice_rows() -> list[list]:
    rows: list[list] = []
    base_date = date(2026, 2, 1)
    for i in range(1, RECORDS + 1):
        lookup = _client_lookup_name(i)
        quote_ref = _ref("Q-SMP", i)
        invoice_id = _ref("INV-SMP", i)
        qty = 1 + (i % 4)
        price = 1800 + i * 42
        total = round(qty * price, 2)
        payment = PAYMENT_STATUSES[i % len(PAYMENT_STATUSES)]
        paid = total if payment == "Paid" else (round(total * 0.4, 2) if payment == "Overdue" else 0)
        due = (base_date + timedelta(days=30 + i)).isoformat() if i % 2 == 0 else ""
        rows.append(
            [
                lookup,
                quote_ref,
                invoice_id,
                f"{100 + i} Billing Street, Suite {i}",
                f"Invoice line {i}",
                qty,
                price,
                payment,
                CURRENCIES[i % len(CURRENCIES)],
                "Bank transfer" if i % 2 == 0 else "Wire",
                due,
                paid,
            ]
        )
    return rows


def build_bl_rows() -> list[list]:
    rows: list[list] = []
    locations = (
        ("Port of Los Angeles", 33.7405, -118.2720),
        ("Rotterdam Europort", 51.9496, 4.1453),
        ("Jebel Ali Terminal", 25.0260, 55.0875),
        ("Singapore PSA", 1.2644, 103.8223),
        ("Felixstowe Berth", 51.9550, 1.3150),
    )
    for i in range(1, RECORDS + 1):
        lookup = _client_lookup_name(i)
        invoice_ref = _ref("INV-SMP", i)
        bl_ref = _ref("BL-SMP", i) if i <= 90 else ""
        label, lat, lon = locations[i % len(locations)]
        if i > 80:
            lat, lon = "", ""
        rows.append(
            [
                lookup,
                invoice_ref,
                bl_ref,
                BL_STATUSES[i % len(BL_STATUSES)],
                f"{label} — checkpoint {i}",
                lat,
                lon,
            ]
        )
    return rows


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    files = {
        "bulk_import_sample_clients.xlsx": _write_data_sheet("clients", build_client_rows()),
        "bulk_import_sample_enquiries.xlsx": _write_data_sheet("enquiries", build_enquiry_rows()),
        "bulk_import_sample_enquiry_line_items.xlsx": _write_data_sheet(
            "enquiry_line_items", build_enquiry_line_item_rows()
        ),
        "bulk_import_sample_quotations.xlsx": _write_data_sheet("quotations", build_quotation_rows()),
        "bulk_import_sample_invoices.xlsx": _write_data_sheet("invoices", build_invoice_rows()),
        "bulk_import_sample_bl.xlsx": _write_data_sheet("bl", build_bl_rows()),
    }

    for name, wb in files.items():
        path = OUT_DIR / name
        wb.save(path)
        print(f"Wrote {path} ({RECORDS} data rows)")

    return 0


if __name__ == "__main__":
    sys.exit(main())
