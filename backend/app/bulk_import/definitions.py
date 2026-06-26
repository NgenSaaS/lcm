"""Field specifications per bulk-import entity type."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

EntityType = Literal[
    "clients",
    "enquiries",
    "enquiry_line_items",
    "quotations",
    "invoices",
    "bl",
]

ENTITY_TYPES: tuple[EntityType, ...] = (
    "clients",
    "enquiries",
    "enquiry_line_items",
    "quotations",
    "invoices",
    "bl",
)


@dataclass(frozen=True)
class FieldSpec:
    name: str
    required: bool
    field_type: str
    default: str
    description: str


CLIENT_FIELDS: list[FieldSpec] = [
    FieldSpec("clientId", False, "string", "", "Optional record id (auto-generated UUID if blank)"),
    FieldSpec("clientName", True, "string", "", "Display name for the client"),
    FieldSpec("email", True, "email", "", "Primary contact email (portal login)"),
    FieldSpec("phone", True, "string", "", "Primary phone number"),
    FieldSpec("companyName", False, "string", "", "Legal / company name"),
    FieldSpec("status", False, "string", "Active", "Active or Inactive"),
    FieldSpec("address", False, "string", "", "Street address"),
    FieldSpec("city", False, "string", "", "City"),
    FieldSpec("state", False, "string", "", "State / region"),
    FieldSpec("country", False, "string", "", "Country code or name"),
    FieldSpec("gstTaxId", False, "string", "", "GST / tax identifier"),
    FieldSpec("industry", False, "string", "", "Industry sector"),
    FieldSpec("contactPersonName", False, "string", "", "Primary contact person"),
    FieldSpec("notes", False, "string", "", "Internal notes"),
]

ENQUIRY_FIELDS: list[FieldSpec] = [
    FieldSpec("clientId", True, "string", "", "Client record id or email"),
    FieldSpec("enquiryId", False, "string", "", "Business enquiry ref (ENQ-…); auto-generated if blank"),
    FieldSpec("inquiryDate", False, "date", "", "Inquiry date (YYYY-MM-DD)"),
    FieldSpec("enquiryTemplate", False, "string", "sea_import", "Template key e.g. sea_import, air_export"),
    FieldSpec("serviceType", False, "string", "sea", "air, sea, road, or multimodal"),
    FieldSpec("shipmentType", False, "string", "import", "import, export, or domestic"),
    FieldSpec("modeType", False, "string", "", "Mode e.g. FCL, LCL (sea)"),
    FieldSpec("incoterms", False, "string", "", "Incoterm code"),
    FieldSpec("status", False, "string", "New", "New, In Progress, Quoted, or Closed"),
    FieldSpec("priority", False, "string", "Normal", "Low, Normal, High, or Critical"),
    FieldSpec("source", False, "string", "website", "Enquiry source code"),
    FieldSpec("commodityDescription", True, "string", "", "Goods / commodity summary"),
    FieldSpec("lineItemDescription", True, "string", "", "First pricing line item description"),
    FieldSpec("hsCode", False, "string", "", "HS code"),
    FieldSpec("cargoCategory", False, "string", "general", "general, fragile, perishable, dangerous"),
    FieldSpec("packagingType", False, "string", "cartons", "pallets, cartons, drums, loose"),
    FieldSpec("numPackages", False, "number", "", "Number of packages"),
    FieldSpec("grossWeightKg", False, "number", "", "Gross weight in kg"),
    FieldSpec("volumeCbm", False, "number", "", "Volume in CBM"),
    FieldSpec("originCountry", False, "string", "", "Origin country code"),
    FieldSpec("originState", False, "string", "", "Origin state / region"),
    FieldSpec("originCity", False, "string", "", "Origin city"),
    FieldSpec("originPortCode", False, "string", "", "Origin port / airport code"),
    FieldSpec("pickupAddress", False, "string", "", "Pickup address"),
    FieldSpec("pickupType", False, "string", "door", "door or port"),
    FieldSpec("destCountry", False, "string", "", "Destination country code"),
    FieldSpec("destState", False, "string", "", "Destination state / region"),
    FieldSpec("destCity", False, "string", "", "Destination city"),
    FieldSpec("destPortCode", False, "string", "", "Destination port / airport code"),
    FieldSpec("deliveryAddress", False, "string", "", "Delivery address"),
    FieldSpec("deliveryType", False, "string", "door", "door or port"),
    FieldSpec("targetBudget", False, "number", "", "Target budget amount"),
    FieldSpec("currency", False, "string", "USD", "Currency code"),
    FieldSpec("enquiryRemarks", False, "string", "", "Remarks / special instructions"),
]

ENQUIRY_LINE_ITEM_FIELDS: list[FieldSpec] = [
    FieldSpec("enquiryRef", True, "string", "", "Target enquiry (ENQ-… or internal id)"),
    FieldSpec("description", True, "string", "", "Line item description"),
    FieldSpec("quantity", False, "number", "1", "Quantity"),
    FieldSpec(
        "assignedPricingUsers",
        False,
        "string",
        "",
        "Comma-separated pricing user ids or emails",
    ),
]

QUOTATION_FIELDS: list[FieldSpec] = [
    FieldSpec("enquiryRef", True, "string", "", "Enquiry ref (ENQ-… or internal id)"),
    FieldSpec("quoteId", False, "string", "", "Business quote ref (Q-…); auto-generated if blank"),
    FieldSpec("clientId", False, "string", "", "Client id or email (defaults from enquiry)"),
    FieldSpec("itemName", True, "string", "", "First line item name"),
    FieldSpec("itemQuantity", False, "number", "1", "Line item quantity"),
    FieldSpec("itemPrice", False, "number", "0", "Unit price"),
    FieldSpec("currency", False, "string", "USD", "Currency code"),
    FieldSpec("status", False, "string", "Draft", "Draft, Sent, Accepted, or Rejected"),
    FieldSpec("discount", False, "number", "0", "Discount amount"),
]

INVOICE_FIELDS: list[FieldSpec] = [
    FieldSpec("quoteRef", True, "string", "", "Quotation ref (Q-… or internal id)"),
    FieldSpec("clientId", True, "string", "", "Client record id or email"),
    FieldSpec("invoiceId", False, "string", "", "Business invoice ref (INV-…); auto-generated if blank"),
    FieldSpec("billingAddress", True, "string", "", "Billing address"),
    FieldSpec("itemName", True, "string", "", "First line item name"),
    FieldSpec("itemQuantity", False, "number", "1", "Line item quantity"),
    FieldSpec("itemPrice", False, "number", "0", "Unit price"),
    FieldSpec("paymentStatus", False, "string", "Pending", "Pending, Paid, or Overdue"),
    FieldSpec("currency", False, "string", "USD", "Currency code"),
    FieldSpec("paymentMethod", False, "string", "", "Payment method"),
    FieldSpec("dueDate", False, "date", "", "Due date (YYYY-MM-DD)"),
    FieldSpec("paidAmount", False, "number", "0", "Amount already paid"),
]

BL_FIELDS: list[FieldSpec] = [
    FieldSpec("invoiceRef", False, "string", "", "Invoice ref (INV-… or internal id)"),
    FieldSpec("quoteRef", False, "string", "", "Quote ref when invoiceRef omitted (needs clientId)"),
    FieldSpec("clientId", False, "string", "", "Client id or email (with quoteRef)"),
    FieldSpec("statusCode", False, "string", "to_be_picked_up", "Shipment tracking status code"),
    FieldSpec("locationLabel", False, "string", "", "Current location label"),
    FieldSpec("latitude", False, "number", "", "Latitude"),
    FieldSpec("longitude", False, "number", "", "Longitude"),
]


FIELD_SPECS: dict[EntityType, list[FieldSpec]] = {
    "clients": CLIENT_FIELDS,
    "enquiries": ENQUIRY_FIELDS,
    "enquiry_line_items": ENQUIRY_LINE_ITEM_FIELDS,
    "quotations": QUOTATION_FIELDS,
    "invoices": INVOICE_FIELDS,
    "bl": BL_FIELDS,
}


def get_field_specs(entity_type: EntityType) -> list[FieldSpec]:
    return FIELD_SPECS[entity_type]


def normalize_entity_type(value: str) -> EntityType:
    v = (value or "").strip().lower()
    if v not in ENTITY_TYPES:
        raise ValueError(f"entityType must be one of: {', '.join(ENTITY_TYPES)}")
    return v  # type: ignore[return-value]
