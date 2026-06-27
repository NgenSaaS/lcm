"""Generate downloadable Excel templates for bulk import."""
from __future__ import annotations

from io import BytesIO

from openpyxl import Workbook
from openpyxl.styles import Font

from app.bulk_import.definitions import EntityType, get_field_specs


def build_template_workbook(entity_type: EntityType) -> BytesIO:
    specs = get_field_specs(entity_type)
    wb = Workbook()
    data_ws = wb.active
    data_ws.title = "Data"

    headers = [s.name for s in specs]
    data_ws.append(headers)
    for cell in data_ws[1]:
        cell.font = Font(bold=True)

    # Example row with defaults where helpful
    example = [s.default if s.default else "" for s in specs]
    if entity_type == "clients":
        example[headers.index("clientName")] = "Acme Logistics"
        example[headers.index("email")] = "contact@acme.example"
        example[headers.index("phone")] = "+1-555-0100"
    elif entity_type == "enquiries":
        if "clientName" in headers:
            example[headers.index("clientName")] = "Acme Logistics"
        if "commodityDescription" in headers:
            example[headers.index("commodityDescription")] = "General cargo"
        if "lineItemDescription" in headers:
            example[headers.index("lineItemDescription")] = "Line item description"
    elif entity_type == "enquiry_line_items":
        if "enquiryRef" in headers:
            example[headers.index("enquiryRef")] = "ENQ-000001-06/2026"
        if "description" in headers:
            example[headers.index("description")] = "Customs clearance"
        if "quantity" in headers:
            example[headers.index("quantity")] = 1
    elif entity_type == "quotations":
        if "clientName" in headers:
            example[headers.index("clientName")] = "Acme Logistics"
        if "enquiryRef" in headers:
            example[headers.index("enquiryRef")] = "ENQ-000001-06/2026"
        if "itemName" in headers:
            example[headers.index("itemName")] = "Freight charge"
    elif entity_type == "invoices":
        if "clientName" in headers:
            example[headers.index("clientName")] = "Acme Logistics"
        if "quoteRef" in headers:
            example[headers.index("quoteRef")] = "Q-000001-06/2026"
        if "billingAddress" in headers:
            example[headers.index("billingAddress")] = "123 Main St"
        if "itemName" in headers:
            example[headers.index("itemName")] = "Invoice line"
    elif entity_type == "bl":
        if "clientName" in headers:
            example[headers.index("clientName")] = "Acme Logistics"
        if "invoiceRef" in headers:
            example[headers.index("invoiceRef")] = "INV-000001-06/2026"
    data_ws.append(example)

    defs_ws = wb.create_sheet("Field definitions")
    defs_ws.append(["Field name", "Required", "Type", "Default", "Description"])
    for cell in defs_ws[1]:
        cell.font = Font(bold=True)
    for s in specs:
        defs_ws.append(
            [
                s.name,
                "Yes" if s.required else "No",
                s.field_type,
                s.default,
                s.description,
            ]
        )

    buf = BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf


def template_filename(entity_type: EntityType) -> str:
    return f"bulk_import_{entity_type}_template.xlsx"
