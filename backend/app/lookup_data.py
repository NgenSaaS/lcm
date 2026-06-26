"""
Canonical lookup-table seed values.

Each constant is a list of ``(code, label, sort_order)`` tuples and feeds:
* the Alembic migration that creates the ``lk_*`` tables,
* the runtime bootstrap that idempotently inserts missing codes on startup,
* the test ``conftest`` which calls the bootstrap after ``Base.metadata.create_all``.

Values mirror the frontend constants (see ``src/pages/enquiries/enquiryShared.js``,
``src/services/emailTemplateCategories.js`` and ``src/data/locations/countries.json``).
"""
from __future__ import annotations

from typing import Final

LookupRow = tuple[str, str, int]


SERVICE_TYPES: Final[list[LookupRow]] = [
    ("air", "Air", 10),
    ("sea", "Sea", 20),
    ("road", "Road", 30),
    ("multimodal", "Multimodal", 40),
]

SHIPMENT_TYPES: Final[list[LookupRow]] = [
    ("import", "Import", 10),
    ("export", "Export", 20),
    ("domestic", "Domestic", 30),
]

CUSTOMER_TYPES: Final[list[LookupRow]] = [
    ("shipper", "Shipper", 10),
    ("consignee", "Consignee", 20),
    ("agent", "Agent", 30),
]

PICKUP_DELIVERY_TYPES: Final[list[LookupRow]] = [
    ("door", "Door", 10),
    ("port", "Port", 20),
]

CARGO_CATEGORIES: Final[list[LookupRow]] = [
    ("general", "General", 10),
    ("fragile", "Fragile", 20),
    ("perishable", "Perishable", 30),
    ("dangerous", "Dangerous", 40),
]

PACKAGING_TYPES: Final[list[LookupRow]] = [
    ("pallets", "Pallets", 10),
    ("cartons", "Cartons", 20),
    ("sacks", "Sacks", 25),
    ("drums", "Drums", 30),
    ("loose", "Loose", 40),
]

ENQUIRY_STATUSES: Final[list[LookupRow]] = [
    ("New", "New", 10),
    ("In Progress", "In Progress", 20),
    ("Quoted", "Quoted", 30),
    ("Closed", "Closed", 40),
]

QUOTATION_STATUSES: Final[list[LookupRow]] = [
    ("Draft", "Draft", 10),
    ("Sent", "Sent", 20),
    ("Accepted", "Accepted", 30),
    ("Rejected", "Rejected", 40),
]

INVOICE_PAYMENT_STATUSES: Final[list[LookupRow]] = [
    ("Pending", "Pending", 10),
    ("Paid", "Paid", 20),
    ("Overdue", "Overdue", 30),
]

PRIORITIES: Final[list[LookupRow]] = [
    ("Low", "Low", 10),
    ("Normal", "Normal", 20),
    ("High", "High", 30),
    ("Critical", "Critical", 40),
    ("Urgent", "Urgent", 50),
]

ENQUIRY_SOURCES: Final[list[LookupRow]] = [
    ("website", "Website", 10),
    ("call", "Call", 20),
    ("email", "Email", 30),
    ("referral", "Referral", 40),
    ("quick_bot", "Quick enquiry bot", 5),
    ("other", "Other", 50),
]

# Mode types are loosely scoped to a service (kept on the row via service_type_code FK).
# (code, label, service_type_code, sort_order) — service_type_code is None for cross-service codes.
ModeTypeRow = tuple[str, str, str | None, int]
MODE_TYPES: Final[list[ModeTypeRow]] = [
    ("FCL", "FCL", "sea", 10),
    ("LCL", "LCL", "sea", 20),
    ("Break-bulk", "Break-bulk", "sea", 30),
    ("FTL", "FTL", "road", 40),
    ("LTL", "LTL", "road", 50),
    ("Standard", "Standard", "air", 60),
    ("Express", "Express", "air", 70),
    ("Charter", "Charter", "air", 80),
]

INCOTERMS: Final[list[LookupRow]] = [
    ("EXW", "EXW", 10),
    ("FCA", "FCA", 20),
    ("CPT", "CPT", 30),
    ("CIP", "CIP", 40),
    ("DAP", "DAP", 50),
    ("DPU", "DPU", 60),
    ("DDP", "DDP", 70),
    ("FAS", "FAS", 80),
    ("FOB", "FOB", 90),
    ("CFR", "CFR", 100),
    ("CIF", "CIF", 110),
]

# (code, label, sort_order) — labels mirror SEA_CONTAINER_TYPES in enquiryShared.js.
SEA_CONTAINER_TYPES: Final[list[LookupRow]] = [
    ("10GP", "10' General Purpose (Dry)", 10),
    ("20GP", "20' General Purpose (Dry) — 20DC / 22G1", 20),
    ("40GP", "40' General Purpose (Dry) — 40DC / 42G1", 30),
    ("40HC", "40' High Cube (Dry) — 45G1", 40),
    ("45HC", "45' High Cube (Dry)", 50),
    ("53GP", "53' General Purpose (Dry, US domestic)", 60),
    ("20HC", "20' High Cube (Dry)", 70),
    ("20RF", "20' Reefer — 22R1", 80),
    ("40RF", "40' Reefer — 42R1", 90),
    ("40HCRF", "40' High Cube Reefer — 45R1", 100),
    ("20OT", "20' Open Top", 110),
    ("40OT", "40' Open Top", 120),
    ("20FR", "20' Flat Rack (collapsible ends)", 130),
    ("40FR", "40' Flat Rack (collapsible ends)", 140),
    ("20PL", "20' Platform", 150),
    ("40PL", "40' Platform", 160),
    ("20TK", "20' Tank (liquid bulk)", 170),
    ("40TK", "40' Tank (liquid bulk)", 180),
    ("ISO20", "20' ISO Tank (hazardous / food-grade)", 190),
    ("20HH", "20' Half Height (bulk, heavy ore)", 200),
    ("40HH", "40' Half Height", 210),
    ("20BK", "20' Bulk (dry bulk)", 220),
    ("40BK", "40' Bulk (dry bulk)", 230),
    ("20GOH", "20' Garment on Hanger", 240),
    ("40GOH", "40' Garment on Hanger", 250),
    ("40OS", "40' Open Side", 260),
    ("20SD", "20' Side Door", 270),
    ("40SD", "40' Side Door", 280),
    ("20RE", "20' Reefer (alt code)", 290),
    ("40RE", "40' Reefer (alt code)", 300),
    ("45GP", "45' General Purpose (Dry)", 310),
    ("20DV", "20' Dry Van (same as 20GP)", 320),
    ("40DV", "40' Dry Van (same as 40GP)", 330),
    ("40NOR", "40' Non-operating Reefer (insulated)", 340),
    ("OTHER", "Other (describe in special instructions)", 350),
]

CURRENCIES: Final[list[LookupRow]] = [
    ("USD", "US Dollar", 10),
    ("EUR", "Euro", 20),
    ("GBP", "British Pound", 30),
    ("INR", "Indian Rupee", 40),
    ("AED", "UAE Dirham", 50),
    ("SGD", "Singapore Dollar", 60),
    ("CNY", "Chinese Yuan", 70),
    ("JPY", "Japanese Yen", 80),
    ("AUD", "Australian Dollar", 90),
    ("CAD", "Canadian Dollar", 100),
]

# Subset of ISO 3166-1 alpha-2 codes used in the frontend's ``countries.json``.
COUNTRIES: Final[list[LookupRow]] = [
    ("IN", "India", 10),
    ("US", "United States", 20),
    ("SG", "Singapore", 30),
    ("AE", "United Arab Emirates", 40),
    ("CN", "China", 50),
    ("HK", "Hong Kong", 60),
    ("TW", "Taiwan", 70),
    ("GB", "United Kingdom", 80),
    ("DE", "Germany", 90),
    ("NL", "Netherlands", 100),
    ("BE", "Belgium", 110),
    ("FR", "France", 120),
    ("IT", "Italy", 130),
    ("ES", "Spain", 140),
    ("PT", "Portugal", 150),
    ("PL", "Poland", 160),
    ("MY", "Malaysia", 170),
    ("TH", "Thailand", 180),
    ("VN", "Vietnam", 190),
    ("ID", "Indonesia", 200),
    ("PH", "Philippines", 210),
    ("JP", "Japan", 220),
    ("KR", "South Korea", 230),
    ("AU", "Australia", 240),
    ("NZ", "New Zealand", 250),
    ("CA", "Canada", 260),
    ("MX", "Mexico", 270),
    ("BR", "Brazil", 271),
    ("ZA", "South Africa", 290),
    ("SA", "Saudi Arabia", 300),
    ("QA", "Qatar", 310),
    ("KW", "Kuwait", 320),
    ("OM", "Oman", 330),
    ("BH", "Bahrain", 340),
    ("BD", "Bangladesh", 350),
    ("LK", "Sri Lanka", 360),
    ("PK", "Pakistan", 370),
    ("EG", "Egypt", 380),
    ("TR", "Turkey", 390),
    ("DK", "Denmark", 400),
    ("SE", "Sweden", 410),
    ("NO", "Norway", 420),
    ("FI", "Finland", 430),
    ("CH", "Switzerland", 440),
    ("AT", "Austria", 450),
    ("IE", "Ireland", 460),
    ("GR", "Greece", 470),
    ("RU", "Russia", 480),
]

PAYMENT_COLLECT_MODES: Final[list[LookupRow]] = [
    ("prepaid", "Prepaid", 10),
    ("collect", "Collect", 20),
]

AIR_AWB_TYPES: Final[list[LookupRow]] = [
    ("house", "House", 10),
    ("master", "Master", 20),
]

EMAIL_TEMPLATE_CATEGORIES: Final[list[LookupRow]] = [
    ("client_email", "Client email", 10),
    ("internal_email", "Internal email", 20),
    ("enquiry", "Enquiries", 30),
    ("quotation", "Quotations", 40),
    ("invoice", "Invoices", 45),
    ("report", "Reports", 50),
]

USER_ROLES: Final[list[LookupRow]] = [
    ("admin", "Admin", 10),
    ("sales", "Sales", 20),
    ("pricing", "Pricing", 30),
    ("boss", "Management", 40),
    ("client_portal", "Client portal", 50),
]

SHIPMENT_TRACKING_STATUSES: Final[list[LookupRow]] = [
    ("to_be_picked_up", "To be picked up", 10),
    ("loaded", "Loaded", 20),
    ("in_transit", "In transit", 30),
    ("delivered", "Delivered", 40),
    ("delayed", "Delayed", 50),
]


# Mapping of table name -> rows, consumed by bootstrap helpers and migrations.
SIMPLE_LOOKUP_TABLES: Final[dict[str, list[LookupRow]]] = {
    "lk_service_type": SERVICE_TYPES,
    "lk_shipment_type": SHIPMENT_TYPES,
    "lk_customer_type": CUSTOMER_TYPES,
    "lk_pickup_delivery_type": PICKUP_DELIVERY_TYPES,
    "lk_cargo_category": CARGO_CATEGORIES,
    "lk_packaging_type": PACKAGING_TYPES,
    "lk_enquiry_status": ENQUIRY_STATUSES,
    "lk_quotation_status": QUOTATION_STATUSES,
    "lk_invoice_payment_status": INVOICE_PAYMENT_STATUSES,
    "lk_priority": PRIORITIES,
    "lk_enquiry_source": ENQUIRY_SOURCES,
    "lk_incoterm": INCOTERMS,
    "lk_sea_container_type": SEA_CONTAINER_TYPES,
    "lk_currency": CURRENCIES,
    "lk_country": COUNTRIES,
    "lk_payment_collect_mode": PAYMENT_COLLECT_MODES,
    "lk_air_awb_type": AIR_AWB_TYPES,
    "lk_email_template_category": EMAIL_TEMPLATE_CATEGORIES,
    "lk_user_role": USER_ROLES,
}

# Seeded after migration 005 creates ``lk_shipment_tracking_status`` (not in 004 _CREATE_LOOKUPS).
SHIPMENT_TRACKING_LOOKUP_TABLE: Final[dict[str, list[LookupRow]]] = {
    "lk_shipment_tracking_status": SHIPMENT_TRACKING_STATUSES,
}
