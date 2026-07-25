"""Per-entity row processors for bulk import."""
from __future__ import annotations

from datetime import date
from typing import Any

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.bulk_import.codes import next_display_code, resolve_display_code
from app.bulk_import.context import ImportContext
from app.bulk_import.resolvers import (
    resolve_client_by_name,
    resolve_client_id,
    resolve_enquiry,
    resolve_invoice_for_bl,
    resolve_quotation,
    resolve_user_ids,
)
from app.crud import client as client_crud
from app.crud import enquiry as enquiry_crud
from app.crud import invoice as invoice_crud
from app.crud import quotation as quotation_crud
from app.crud import shipment as shipment_crud
from app.lookup_data import MODE_TYPES
from app.models import LkShipmentTrackingStatus, Shipment
from app.schemas.client import ClientWrite
from app.schemas.enquiry import EnquiryWrite, LineItemWrite
from app.schemas.invoice import InvoiceItemWrite, InvoiceWrite
from app.schemas.quotation import QuotationItemWrite, QuotationWrite
from app.schemas.shipment import ShipmentPatch
from app.services.shipment_lifecycle import ensure_shipment_for_invoice


def _str(v: Any) -> str | None:
    if v is None:
        return None
    s = str(v).strip()
    return s if s else None


def _pick(row: dict[str, Any], *keys: str) -> str | None:
    for k in keys:
        v = _str(row.get(k))
        if v:
            return v
    return None


def _float(v: Any, default: float = 0.0) -> float:
    if v is None or v == "":
        return default
    try:
        return float(v)
    except (TypeError, ValueError):
        raise ValueError(f"invalid number: {v!r}") from None


def _optional_float(v: Any) -> float | None:
    if v is None or v == "":
        return None
    return _float(v)


def _optional_int(v: Any) -> int | None:
    if v is None or v == "":
        return None
    try:
        return int(float(v))
    except (TypeError, ValueError):
        raise ValueError(f"invalid integer: {v!r}") from None


def _parse_date(v: Any) -> date | None:
    if v is None or v == "":
        return None
    if isinstance(v, date):
        return v
    s = str(v).strip()
    if not s:
        return None
    try:
        return date.fromisoformat(s[:10])
    except ValueError as e:
        raise ValueError(f"invalid date: {s!r} (use YYYY-MM-DD)") from e


def _normalize_status(value: str | None, allowed: dict[str, str], default: str) -> str:
    raw = _str(value) or default
    if raw in allowed.values():
        return raw
    key = raw.lower().replace("_", " ").replace("-", " ")
    for code, label in allowed.items():
        if code.lower() == key or label.lower() == key:
            return code
    return raw


_ENQUIRY_STATUS = {
    "New": "New",
    "In Progress": "In Progress",
    "Quoted": "Quoted",
    "Closed": "Closed",
}

_QUOTE_STATUS = {
    "Draft": "Draft",
    "Sent": "Sent",
    "Accepted": "Accepted",
    "Rejected": "Rejected",
}

_VALID_MODE_TYPES = frozenset(code for code, *_ in MODE_TYPES)


def process_client_row(ctx: ImportContext, row: dict[str, Any]) -> None:
    db = ctx.db
    client_name = _str(row.get("clientName"))
    if not client_name:
        raise ValueError("clientName is required")
    try:
        body = ClientWrite(
            id=next_display_code(ctx.allocator, "client"),
            client_name=client_name,
            email=_str(row.get("email")) or "",
            phone=_str(row.get("phone")) or "",
            company_name=_str(row.get("companyName")),
            status=_str(row.get("status")) or "Active",
            address=_str(row.get("address")),
            city=_str(row.get("city")),
            state=_str(row.get("state")),
            country=_str(row.get("country")),
            gst_tax_id=_str(row.get("gstTaxId")),
            industry=_str(row.get("industry")),
            contact_person_name=_str(row.get("contactPersonName")),
            notes=_str(row.get("notes")),
        )
    except ValidationError as e:
        raise ValueError("; ".join(f"{err['loc']}: {err['msg']}" for err in e.errors())) from e
    client_crud.create_client(db, body)


def process_enquiry_row(ctx: ImportContext, row: dict[str, Any]) -> None:
    db = ctx.db
    client_id = resolve_client_id(db, row)
    line_desc = _str(row.get("lineItemDescription"))
    if not line_desc:
        raise ValueError("lineItemDescription is required")
    commodity = _str(row.get("commodityDescription"))
    if not commodity:
        raise ValueError("commodityDescription is required")

    display_id = resolve_display_code(ctx.allocator, "enquiry", _str(row.get("enquiryId")))
    status = _normalize_status(_str(row.get("status")), _ENQUIRY_STATUS, "New")
    mode_type = _str(row.get("modeType"))
    if mode_type and mode_type not in _VALID_MODE_TYPES:
        raise ValueError(f"unknown modeType: {mode_type}")

    try:
        body = EnquiryWrite(
            client_id=client_id,
            enquiry_id=display_id,
            inquiry_date=_parse_date(row.get("inquiryDate")),
            enquiry_template=_str(row.get("enquiryTemplate")) or "sea_import",
            service_type=_str(row.get("serviceType")) or "sea",
            shipment_type=_str(row.get("shipmentType")) or "import",
            mode_type=mode_type,
            incoterms=_str(row.get("incoterms")),
            status=status,
            priority=_str(row.get("priority")) or "Normal",
            source=_str(row.get("source")) or "website",
            commodity_description=commodity,
            hs_code=_str(row.get("hsCode")),
            cargo_category=_str(row.get("cargoCategory")) or "general",
            packaging_type=_str(row.get("packagingType")) or "cartons",
            num_packages=_optional_int(row.get("numPackages")),
            gross_weight_kg=_optional_float(row.get("grossWeightKg")),
            volume_cbm=_optional_float(row.get("volumeCbm")),
            origin_country=_str(row.get("originCountry")),
            origin_state=_str(row.get("originState")),
            origin_city=_str(row.get("originCity")),
            origin_port_code=_str(row.get("originPortCode")),
            pickup_address=_str(row.get("pickupAddress")),
            pickup_type=_str(row.get("pickupType")) or "door",
            dest_country=_str(row.get("destCountry")),
            dest_state=_str(row.get("destState")),
            dest_city=_str(row.get("destCity")),
            dest_port_code=_str(row.get("destPortCode")),
            delivery_address=_str(row.get("deliveryAddress")),
            delivery_type=_str(row.get("deliveryType")) or "door",
            target_budget=_optional_float(row.get("targetBudget")),
            currency=_str(row.get("currency")) or "USD",
            enquiry_remarks=_str(row.get("enquiryRemarks")),
            line_items=[LineItemWrite(description=line_desc, quantity=1)],
        )
    except ValidationError as e:
        raise ValueError("; ".join(f"{err['loc']}: {err['msg']}" for err in e.errors())) from e
    enquiry_crud.create_enquiry(db, body)


def process_enquiry_line_item_row(ctx: ImportContext, row: dict[str, Any]) -> None:
    db = ctx.db
    enquiry_ref = _pick(row, "enquiryRef", "enquiryId")
    if not enquiry_ref:
        raise ValueError("enquiryRef is required")
    enquiry = resolve_enquiry(db, enquiry_ref)

    description = _str(row.get("description"))
    if not description:
        raise ValueError("description is required")

    qty_raw = row.get("quantity")
    quantity = 1
    if qty_raw not in (None, ""):
        quantity = max(1, int(_float(qty_raw, 1.0)))

    assignees = resolve_user_ids(db, _str(row.get("assignedPricingUsers")))

    try:
        item = LineItemWrite(
            description=description,
            quantity=quantity,
            assigned_pricing_user_ids=assignees,
        )
    except ValidationError as e:
        raise ValueError("; ".join(f"{err['loc']}: {err['msg']}" for err in e.errors())) from e

    enquiry_crud.append_enquiry_line_items(db, enquiry.id, [item])


def process_quotation_row(ctx: ImportContext, row: dict[str, Any]) -> None:
    db = ctx.db
    client_name = _pick(row, "clientName")
    if not client_name:
        raise ValueError("clientName is required")
    client_id = resolve_client_by_name(db, client_name)

    enquiry_ref = _pick(row, "enquiryRef", "enquiryId")
    if not enquiry_ref:
        raise ValueError("enquiryRef is required")
    enquiry = resolve_enquiry(db, enquiry_ref)
    if enquiry.client_id and enquiry.client_id != client_id:
        raise ValueError("clientName does not match the linked enquiry client")

    item_name = _str(row.get("itemName"))
    if not item_name:
        raise ValueError("itemName is required")

    quote_display = resolve_display_code(ctx.allocator, "quotation", _str(row.get("quoteId")))
    status = _normalize_status(_str(row.get("status")), _QUOTE_STATUS, "Draft")

    try:
        body = QuotationWrite(
            client_id=client_id,
            enquiry_id=enquiry.id,
            quote_id=quote_display,
            status=status,
            currency=_str(row.get("currency")) or "USD",
            discount=_float(row.get("discount"), 0.0),
            items=[
                QuotationItemWrite(
                    name=item_name,
                    quantity=_float(row.get("itemQuantity"), 1.0),
                    price=_float(row.get("itemPrice"), 0.0),
                )
            ],
        )
    except ValidationError as e:
        raise ValueError("; ".join(f"{err['loc']}: {err['msg']}" for err in e.errors())) from e
    quotation_crud.create_quotation(db, body)


def process_invoice_row(ctx: ImportContext, row: dict[str, Any]) -> None:
    db = ctx.db
    quote_ref = _pick(row, "quoteRef", "quoteId")
    if not quote_ref:
        raise ValueError("quoteRef is required")
    quote = resolve_quotation(db, quote_ref)
    client_id = resolve_client_id(db, row)

    if quote.client_id and quote.client_id != client_id:
        raise ValueError("clientName does not match the linked quotation client")

    billing = _str(row.get("billingAddress"))
    if not billing:
        raise ValueError("billingAddress is required")
    item_name = _str(row.get("itemName"))
    if not item_name:
        raise ValueError("itemName is required")

    qty = _float(row.get("itemQuantity"), 1.0)
    price = _float(row.get("itemPrice"), 0.0)
    total = round(qty * price, 2)
    paid = _float(row.get("paidAmount"), 0.0)
    due = max(0.0, round(total - paid, 2))
    invoice_display = resolve_display_code(ctx.allocator, "invoice", _str(row.get("invoiceId")))

    try:
        body = InvoiceWrite(
            client_id=client_id,
            invoice_id=invoice_display,
            quote_id=quote.id,
            billing_address=billing,
            payment_status=_str(row.get("paymentStatus")) or "Pending",
            payment_method=_str(row.get("paymentMethod")),
            currency=_str(row.get("currency")) or "USD",
            due_date=_str(row.get("dueDate")),
            total_amount=total,
            paid_amount=paid,
            due_amount=due,
            items=[InvoiceItemWrite(name=item_name, quantity=qty, price=price)],
        )
    except ValidationError as e:
        raise ValueError("; ".join(f"{err['loc']}: {err['msg']}" for err in e.errors())) from e
    invoice_crud.create_invoice(db, body)


def process_bl_row(ctx: ImportContext, row: dict[str, Any]) -> None:
    db = ctx.db
    inv = resolve_invoice_for_bl(db, row)
    bl_ref = resolve_display_code(
        ctx.allocator,
        "bl",
        _pick(row, "blRef", "blId", "trackingPublicId"),
    )

    shipment = db.scalars(select(Shipment).where(Shipment.invoice_id == inv.id)).first()
    if not shipment:
        shipment = ensure_shipment_for_invoice(db, inv, tracking_public_id=bl_ref)
        if not shipment:
            raise ValueError(
                "invoice is not eligible for tracking (needs client and payment status)"
            )
    else:
        shipment.tracking_public_id = bl_ref

    status_code = _str(row.get("statusCode")) or "to_be_picked_up"
    if not db.get(LkShipmentTrackingStatus, status_code):
        raise ValueError(f"unknown statusCode: {status_code}")

    lat_raw = row.get("latitude")
    lon_raw = row.get("longitude")
    lat = _float(lat_raw) if lat_raw not in (None, "") else None
    lon = _float(lon_raw) if lon_raw not in (None, "") else None

    patch = ShipmentPatch(
        status_code=status_code,
        location_label=_str(row.get("locationLabel")),
        latitude=lat,
        longitude=lon,
    )
    out = shipment_crud.patch_shipment(db, shipment.id, patch)
    if not out:
        raise ValueError("failed to update shipment")


ROW_PROCESSORS = {
    "clients": process_client_row,
    "enquiries": process_enquiry_row,
    "enquiry_line_items": process_enquiry_line_item_row,
    "quotations": process_quotation_row,
    "invoices": process_invoice_row,
    "bl": process_bl_row,
}
