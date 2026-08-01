"""
Demo / sample CRM rows (sample_* ids) — used by CLI script and admin API.

Requires demo users in `users` (API lifespan seed or tests).
Non-default tenants namespace ids as ``{slug}_sample_*`` / ``{slug}_bulk_*`` so multiple
tenants can hold full demo datasets without PK collisions.
"""
from __future__ import annotations

import os
import re
from contextvars import ContextVar
from datetime import date, timedelta
from typing import Any

from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session

from app.crud import client as client_crud
from app.crud import email_template as email_crud
from app.crud import enquiry as enquiry_crud
from app.crud import invoice as invoice_crud
from app.crud import quotation as quotation_crud
from app.business_code import CodeAllocator
from app.demo_image_urls import dicebear_company_logo
from app.demo_users import (
    DEMO_SEED_EXTRA_STAFF,
    DEMO_STAFF_BASE_IDS,
    DemoStaffSpec,
    commit_demo_staff_users,
    demo_pricing_assignment_for_index,
    demo_pricing_user_ids,
    demo_sales_assignee_rotation,
    demo_staff_display,
    demo_staff_ids_for_role,
    namespaced_staff_id,
    set_demo_staff_prefix,
)
from app.models import (
    BrevoSettings,
    Client,
    CrmBrandingSettings,
    DemoSeedMarker,
    EmailTemplate,
    Enquiry,
    Invoice,
    Quotation,
    Shipment,
    Tenant,
    UiSettings,
    User,
)
from app.services.client_portal_user import ensure_portal_user_for_client
from app.services.demo_branding import demo_branding_for_slug
from app.services.enquiry_normalize import normalize_enquiry_dict, route_banner_label
from app.services.shipment_lifecycle import ensure_shipment_for_invoice
from app.redis_cache import cache_delete
from app.schemas.client import ClientWrite
from app.schemas.email_template import EmailTemplateWrite
from app.schemas.enquiry import EnquiryWrite
from app.schemas.invoice import InvoiceWrite
from app.schemas.quotation import QuotationWrite
from app.schemas.settings import BrevoSettingsWrite, UiSettingsWrite
from app.seed_marshal import strip_to_model
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id, tenant_cache_prefix


def _seed_tid() -> str:
    return get_current_tenant_id() or DEFAULT_TENANT_ID


def _ensure_demo_print_branding(db: Session) -> None:
    """Upsert India FF letterhead + GSTIN + BANK + company logo for printable docs."""
    tid = _seed_tid()
    tenant = db.get(Tenant, tid)
    slug = (tenant.slug if tenant else None) or "default"
    name = (tenant.name if tenant else None) or slug
    brand = demo_branding_for_slug(slug, fallback_name=name)
    row = db.get(CrmBrandingSettings, tid)
    if not row:
        row = CrmBrandingSettings(tenant_id=tid)
        db.add(row)
    row.application_name = brand["applicationName"]
    row.document_header = brand["documentHeader"]
    row.company_logo_url = brand["companyLogoUrl"]
    db.flush()


def _enrich_demo_shipments_carrier_refs(db: Session) -> int:
    """Fill AWB/flight/IATA on demo shipments so Neutral AWB prints are not placeholders."""
    sample_inv = set(_sample_inv_ids())
    updated = 0
    for s in db.scalars(select(Shipment).where(Shipment.invoice_id.in_(sample_inv))).all():
        # Air sample invoice → Neutral AWB fields
        if s.invoice_id.endswith("sample_inv_pending") or s.invoice_id == "sample_inv_pending":
            s.awb_number = s.awb_number or "020-12345675"
            s.flight_iata = s.flight_iata or "LH401"
            s.flight_number = s.flight_number or "401"
            s.dep_iata = s.dep_iata or "ORD"
            s.arr_iata = s.arr_iata or "FRA"
            s.carrier_code = s.carrier_code or "LH"
            s.service_type_code = s.service_type_code or "air"
            updated += 1
        elif s.invoice_id.endswith("sample_inv_paid") or s.invoice_id == "sample_inv_paid":
            s.bill_of_lading = s.bill_of_lading or "MAEU1234567890"
            s.carrier_code = s.carrier_code or "MAEU"
            s.service_type_code = s.service_type_code or "sea"
            updated += 1
        elif s.invoice_id.endswith("sample_inv_overdue") or s.invoice_id == "sample_inv_overdue":
            s.tracking_number = s.tracking_number or "CMR-DEMO-7781"
            s.service_type_code = s.service_type_code or "road"
            updated += 1
    if updated:
        db.flush()
    return updated


_demo_id_prefix: ContextVar[str] = ContextVar("demo_id_prefix", default="")


def _id_prefix() -> str:
    return _demo_id_prefix.get() or ""


def _nid(base_id: str) -> str:
    p = _id_prefix()
    if not p or not base_id:
        return base_id
    if base_id.startswith(p):
        return base_id
    return f"{p}{base_id}"


def _needs_demo_nid(s: str) -> bool:
    """True for demo CRM / child-row ids that must be tenant-prefixed."""
    if not s:
        return False
    if s in DEMO_STAFF_BASE_IDS:
        return True
    return s.startswith(("sample_", "bulk_", "cargo_", "li_", "pq_"))


def _remap_demo_refs(obj: Any) -> Any:
    """Prefix sample_*/bulk_*/child-row/u_* references when seeding a non-default tenant."""
    p = _id_prefix()
    if not p:
        return obj
    if isinstance(obj, dict):
        out: dict[Any, Any] = {}
        for k, v in obj.items():
            nk = _nid(k) if isinstance(k, str) and _needs_demo_nid(k) else k
            out[nk] = _remap_demo_refs(v)
        return out
    if isinstance(obj, list):
        return [_remap_demo_refs(x) for x in obj]
    if isinstance(obj, str):
        if _needs_demo_nid(obj):
            return _nid(obj)
        return obj
    return obj


def begin_demo_seed_namespace(db: Session) -> str:
    """Set id/staff prefix for current tenant. Empty for default tenant."""
    tid = _seed_tid()
    if tid == DEFAULT_TENANT_ID:
        _demo_id_prefix.set("")
        set_demo_staff_prefix("")
        return ""
    from app.models.tenant import Tenant

    t = db.get(Tenant, tid)
    slug = (t.slug if t else "").strip().lower()
    safe = re.sub(r"[^a-z0-9]+", "", slug) or re.sub(r"[^a-z0-9]+", "", tid.lower()) or "t"
    prefix = f"{safe}_"
    _demo_id_prefix.set(prefix)
    set_demo_staff_prefix(prefix)
    return prefix


def end_demo_seed_namespace() -> None:
    _demo_id_prefix.set("")
    set_demo_staff_prefix("")


SAMPLE_TAG = "sampleData"
VERSION = "v12"

# Bulk demo rows (ids bulk_*) — per entity type, plus curated sample_* rows.
# Override for load tests: DEMO_BULK_COUNT=25000 (~100k CRM rows across clients/enquiries/quotations/invoices).
BULK_COUNT = max(0, int(os.environ.get("DEMO_BULK_COUNT", "1000")))
BULK_CLI_PREFIX = "bulk_cli_"
BULK_ENQ_PREFIX = "bulk_enq_"
BULK_Q_PREFIX = "bulk_q_"
BULK_INV_PREFIX = "bulk_inv_"
BATCH_FLUSH = 200


def _bulk_cli_pfx() -> str:
    return _nid(BULK_CLI_PREFIX)


def _bulk_enq_pfx() -> str:
    return _nid(BULK_ENQ_PREFIX)


def _bulk_q_pfx() -> str:
    return _nid(BULK_Q_PREFIX)


def _bulk_inv_pfx() -> str:
    return _nid(BULK_INV_PREFIX)

# Rotate tracking status on demo shipments (matches ``lk_shipment_tracking_status``).
_DEMO_TRACKING_STATUSES = (
    "to_be_picked_up",
    "loaded",
    "in_transit",
    "delivered",
    "delayed",
)

NOW = date.today().isoformat()
YESTERDAY = (date.today() - timedelta(days=1)).isoformat()
NEXT_WEEK = (date.today() + timedelta(days=7)).isoformat()

_SALES_CHANNEL_LEGACY = {"direct": "sales", "partner": "corporate"}
_PORT_HINTS = {
    "Chicago": "ORD",
    "Frankfurt": "FRA",
    "Boston": "BOS",
    "London": "LHR",
    "Ho Chi Minh City": "SGN",
    "Los Angeles": "LAX",
    "Hamburg": "HAM",
    "Warsaw": "WAW",
    "Singapore": "SIN",
    "Shanghai": "PVG",
    "Rotterdam": "RTM",
    "New York": "JFK",
}


def _enrich_enquiry_demo_payload(data: dict[str, Any]) -> dict[str, Any]:
    """Fill sparse demo enquiry rows so edit forms show realistic values."""
    out = dict(data)
    service = str(out.get("serviceType") or "air").lower()
    origin_city = str(out.get("originCity") or "Origin")
    dest_city = str(out.get("destCity") or "Destination")
    origin_country = str(out.get("originCountry") or "US")
    dest_country = str(out.get("destCountry") or "GB")
    commodity = str(out.get("commodityDescription") or "General cargo")
    row_id = str(out.get("id") or "demo")

    sc = str(out.get("salesChannel") or "").strip()
    if sc in _SALES_CHANNEL_LEGACY:
        out["salesChannel"] = _SALES_CHANNEL_LEGACY[sc]
    elif not sc:
        out.setdefault("salesChannel", "sales")

    out.setdefault("source", "email")
    out.setdefault("shipmentType", "export")
    out.setdefault(
        "enquiryTemplate",
        {"air": "air_export", "sea": "sea_export", "road": "road_ftl"}.get(service, "air_export"),
    )
    out.setdefault("incoterms", "FOB")
    out.setdefault("priority", "Normal")
    out.setdefault("contactPhone", "+1-555-0100")
    out.setdefault("customerType", "shipper")
    out.setdefault("gstTaxId", "DEMO-TAX-ID")

    origin_port = str(out.get("originPortCode") or _PORT_HINTS.get(origin_city, origin_city[:3].upper()))
    dest_port = str(out.get("destPortCode") or _PORT_HINTS.get(dest_city, dest_city[:3].upper()))
    out.setdefault("originPortCode", origin_port)
    out.setdefault("destPortCode", dest_port)
    out.setdefault("pickupType", "door")
    out.setdefault("pickupAddress", f"Demo pickup — {origin_city}, {origin_country}")
    out.setdefault("deliveryType", "port")
    out.setdefault("deliveryAddress", f"Demo delivery — {dest_city}, {dest_country}")
    if not str(out.get("routePolText") or "").strip():
        out["routePolText"] = route_banner_label(origin_port, origin_city)
    if not str(out.get("routePodText") or "").strip():
        out["routePodText"] = route_banner_label(dest_port, dest_city)

    out.setdefault("hsCode", "9999.00")
    out.setdefault("cargoCategory", "general")
    out.setdefault("packagingType", "cartons")
    out.setdefault("numPackages", 5)
    out.setdefault("grossWeightKg", 500)
    out.setdefault("netWeightKg", 475)
    out.setdefault("volumeCbm", 2.5)
    out.setdefault("enquiryRemarks", "Demo seed — populated for edit form preview.")
    out.setdefault("dangerousGoods", "no")
    out.setdefault("tempControlRequired", "no")

    if not out.get("cargoLines"):
        out["cargoLines"] = [
            {
                "id": f"cargo_{row_id}",
                "description": commodity,
                "packagingType": out.get("packagingType", "cartons"),
                "quantity": out.get("numPackages", 5),
                "grossWeightKg": out.get("grossWeightKg"),
                "volumeCbm": out.get("volumeCbm"),
                "dimensionsCm": "100×80×60",
            }
        ]

    out.setdefault("additionalServiceTags", ["Cargo Insurance"])
    out.setdefault("enquiryValidUntil", NEXT_WEEK)
    out.setdefault("targetBudget", 25000)
    out.setdefault("insuranceRequired", "no")
    out.setdefault("readyDate", NEXT_WEEK)
    out.setdefault("pickupDate", NEXT_WEEK)
    out.setdefault("expectedDeliveryDate", (date.today() + timedelta(days=14)).isoformat())
    out.setdefault("deadlineSla", (date.today() + timedelta(days=5)).isoformat())
    out.setdefault("followUpDate", (date.today() + timedelta(days=2)).isoformat())
    out.setdefault("targetBudget", 5000)
    out.setdefault("paymentTerms", "Net 30")
    out.setdefault("paymentCollectMode", "prepaid")
    out.setdefault("branchLocation", origin_city)
    out.setdefault("attachHasPackingList", True)

    if service == "air":
        out.setdefault("airChargeableWeightKg", 550)
        out.setdefault("airPreferredAirline", "Demo Airline")
        out.setdefault("airTransitTimeReq", "48h")
        out.setdefault("airAwbType", "house")
    elif service == "sea":
        out.setdefault("seaContainerType", "20GP")
        out.setdefault("seaIncotermsLocation", dest_city)
    elif service == "road":
        if str(out.get("roadLoadType") or "").strip() == "half":
            out["roadLoadType"] = "partial"
        out.setdefault("roadLoadType", "full")
        out.setdefault("roadVehicleType", "box_truck")

    return normalize_enquiry_dict(out)
LAST_WEEK = (date.today() - timedelta(days=10)).isoformat()
OVERDUE = (date.today() - timedelta(days=5)).isoformat()

def _sales_user_for_index(i: int) -> tuple[str, str]:
    rot = demo_sales_assignee_rotation()
    uid = rot[i % len(rot)]
    return uid, demo_staff_display(uid)["name"]


def _pricing_users_for_index(i: int, status: str) -> list[str]:
    """Assign pricing team by row across all pricing demo users."""
    return demo_pricing_assignment_for_index(i, status)


def _line_pricing_assignees(line_idx: int, pricing_ids: list[str]) -> list[str]:
    if not pricing_ids:
        return []
    if len(pricing_ids) == 1:
        return pricing_ids
    if line_idx == 0:
        return pricing_ids
    return [pricing_ids[min(1, len(pricing_ids) - 1)]]


def _option_letter(opt_idx: int) -> str:
    if opt_idx < 26:
        return chr(65 + opt_idx)
    return str(opt_idx + 1)


def _build_pricing_by_user(
    scope: str,
    line_items: list[dict],
    pricing_user_ids: list[str],
    currency: str,
    *,
    status: str,
    seed: int = 0,
) -> dict[str, dict[str, list[dict]]]:
    if not pricing_user_ids:
        return {}
    if status == "New" and seed % 5 != 0:
        return {}
    if status == "Closed" and seed % 4 == 0:
        return {}

    pbu: dict[str, dict[str, list[dict]]] = {}
    base_amt = 500.0 + (seed * 73) % 28000
    for uidx, uid in enumerate(pricing_user_ids):
        by_line: dict[str, list[dict]] = {}
        for li_idx, li in enumerate(line_items):
            line_id = str(li["id"])
            n_opts = 1 + ((seed + uidx + li_idx) % 3)
            rows: list[dict] = []
            for opt_idx in range(n_opts):
                amt = round(base_amt * (0.82 + 0.11 * opt_idx + 0.04 * uidx + 0.03 * li_idx), 2)
                desc = str(li.get("description", "Line"))[:55]
                rows.append(
                    {
                        "id": f"pq_{scope}_{uid}_{li_idx}_{opt_idx}",
                        "label": f"Option {_option_letter(opt_idx)} — {desc}",
                        "amount": amt,
                        "currency": currency,
                    }
                )
            by_line[line_id] = rows
        pbu[uid] = by_line
    return pbu


SAMPLE_CLIENT_IDS_BASE = [
    "sample_cli_acme",
    "sample_cli_globex",
    "sample_cli_initech",
    "sample_cli_wayne",
]
SAMPLE_ENQUIRY_IDS_BASE = [
    "sample_enq_new_air",
    "sample_enq_sea_progress",
    "sample_enq_road_quoted",
    "sample_enq_closed",
    "sample_enq_critical",
    "sample_enq_admin_pipeline",
    "sample_enq_pricing1_queue",
    "sample_enq_pricing2_queue",
    *[f"sample_enq_staff_{u.id}" for u in DEMO_SEED_EXTRA_STAFF],
]
SAMPLE_QUOTE_IDS_BASE = [
    "sample_q_draft",
    "sample_q_sent",
    "sample_q_accepted",
    "sample_q_rejected",
    "sample_q_no_token",
    "sample_q_multiline",
]
SAMPLE_INV_IDS_BASE = [
    "sample_inv_pending",
    "sample_inv_paid",
    "sample_inv_overdue",
    "sample_inv_partial",
]

# Invoice row id → quotation PK (``invoice.quote_id`` stores the quotation's human ``quoteId``).
SAMPLE_INVOICE_QUOTE_PK_BASE: dict[str, str] = {
    "sample_inv_pending": "sample_q_sent",
    "sample_inv_paid": "sample_q_accepted",
    "sample_inv_overdue": "sample_q_rejected",
    "sample_inv_partial": "sample_q_multiline",
}


def _sample_client_ids() -> list[str]:
    return [_nid(x) for x in SAMPLE_CLIENT_IDS_BASE]


def _sample_enquiry_ids() -> list[str]:
    return [_nid(x) for x in SAMPLE_ENQUIRY_IDS_BASE]


def _sample_quote_ids() -> list[str]:
    return [_nid(x) for x in SAMPLE_QUOTE_IDS_BASE]


def _sample_inv_ids() -> list[str]:
    return [_nid(x) for x in SAMPLE_INV_IDS_BASE]


def _sample_invoice_quote_pk() -> dict[str, str]:
    return {_nid(k): _nid(v) for k, v in SAMPLE_INVOICE_QUOTE_PK_BASE.items()}


# Back-compat aliases used elsewhere in this module (resolved at call time via functions preferred).
SAMPLE_CLIENT_IDS = SAMPLE_CLIENT_IDS_BASE
SAMPLE_ENQUIRY_IDS = SAMPLE_ENQUIRY_IDS_BASE
SAMPLE_QUOTE_IDS = SAMPLE_QUOTE_IDS_BASE
SAMPLE_INV_IDS = SAMPLE_INV_IDS_BASE
SAMPLE_INVOICE_QUOTE_PK = SAMPLE_INVOICE_QUOTE_PK_BASE


class _Doc:
    """Legacy JSON-shaped row used only to hold factory data below (id + data dict)."""

    __slots__ = ("id", "data")

    def __init__(self, id: str, data: dict) -> None:
        self.id = id
        self.data = data


def _row(id: str, data: dict) -> _Doc:
    return _Doc(_nid(id), _remap_demo_refs(data))


# Factory helpers keep the same call shape as the old JSONB models.
ClientRow = EnquiryRow = QuotationRow = InvoiceRow = EmailTemplateRow = _row


class _AppSet:
    __slots__ = ("key", "data")

    def __init__(self, key: str, data: dict) -> None:
        self.key = key
        self.data = data


AppSettingsRow = _AppSet


def _delete_demo_portal_users(db: Session) -> None:
    """Remove portal logins tied to demo clients before client rows are deleted."""
    sample_ids = _sample_client_ids()
    if sample_ids:
        db.execute(delete(User).where(User.role == "client_portal", User.client_id.in_(sample_ids)))
    db.execute(delete(User).where(User.role == "client_portal", User.client_id.like(f"{_bulk_cli_pfx()}%")))


def _commit_demo_staff_users(db: Session) -> int:
    """Insert missing staff demo logins and commit in their own transaction (survives client seed rollbacks)."""
    return commit_demo_staff_users(db)


def _ensure_demo_shipments_for_invoices(db: Session) -> int:
    """
    Create shipment tracking rows for demo invoices (sample_* + bulk_*).

    Demo invoice staging skips per-row shipment creation for delete/replace ordering;
    this backfills one shipment per eligible invoice with varied tracking status.
    """
    invs = db.scalars(
        select(Invoice).where(
            or_(
                Invoice.id.in_(_sample_inv_ids()),
                Invoice.id.like(f"{_bulk_inv_pfx()}%"),
            )
        )
    ).all()
    if not invs:
        return 0

    inv_ids = [inv.id for inv in invs]
    already = set(
        db.scalars(select(Shipment.invoice_id).where(Shipment.invoice_id.in_(inv_ids))).all()
    )

    created = 0
    for idx, inv in enumerate(invs):
        if inv.id in already:
            continue
        row = ensure_shipment_for_invoice(db, inv)
        if row is None:
            continue
        city, country = _CITY_POOL[idx % len(_CITY_POOL)]
        row.status_code = _DEMO_TRACKING_STATUSES[idx % len(_DEMO_TRACKING_STATUSES)]
        row.location_label = f"{city}, {country} — demo tracking"
        if idx % 4 == 0:
            row.latitude = round(40.0 + (idx % 20) * 0.35, 5)
            row.longitude = round(-95.0 + (idx % 30) * 0.5, 5)
        created += 1
        if created % BATCH_FLUSH == 0:
            db.flush()

    if created:
        db.flush()
    return created


def _ensure_portal_users_for_seeded_clients(db: Session) -> int:
    """Backfill client portal users for all demo clients (sample_* and bulk_*)."""
    ensured = 0
    sample_pfx = _nid("sample_cli_")
    bulk_pfx = _bulk_cli_pfx()
    for c in client_crud.list_clients(db):
        cid = str(c.get("id") or "")
        if not (cid.startswith(sample_pfx) or cid.startswith(bulk_pfx)):
            continue
        email = c.get("email")
        if not email:
            continue
        try:
            ensure_portal_user_for_client(
                db,
                cid,
                str(email),
                str(c.get("clientName") or c.get("companyName") or ""),
            )  # returns (user, initial_plain); seed does not surface the password
            ensured += 1
        except ValueError:
            continue
    return ensured


def _delete_samples(db: Session) -> None:
    _delete_demo_portal_users(db)
    sample_cli = _sample_client_ids()
    sample_inv = _sample_inv_ids()
    bulk_cli_pfx = _bulk_cli_pfx()
    bulk_inv_pfx = _bulk_inv_pfx()
    bulk_q_pfx = _bulk_q_pfx()
    bulk_enq_pfx = _bulk_enq_pfx()
    # Tracking rows FK `shipments.client_id` → clients (RESTRICT). Clear demo shipments first so
    # client/invoice deletes never hit FK errors (also safe if invoice CASCADE path differs by backend).
    db.execute(delete(Shipment).where(Shipment.invoice_id.like(f"{bulk_inv_pfx}%")))
    db.execute(delete(Shipment).where(Shipment.client_id.like(f"{bulk_cli_pfx}%")))
    if sample_inv:
        db.execute(delete(Shipment).where(Shipment.invoice_id.in_(sample_inv)))
    if sample_cli:
        db.execute(delete(Shipment).where(Shipment.client_id.in_(sample_cli)))

    # Remove bulk demo rows — by id prefix and by client_id (UI-created rows may not use bulk_* ids).
    bulk_cli = Client.id.like(f"{bulk_cli_pfx}%")
    db.execute(
        delete(Invoice).where(or_(Invoice.id.like(f"{bulk_inv_pfx}%"), Invoice.client_id.like(f"{bulk_cli_pfx}%")))
    )
    db.execute(
        delete(Quotation).where(
            or_(Quotation.id.like(f"{bulk_q_pfx}%"), Quotation.client_id.like(f"{bulk_cli_pfx}%"))
        )
    )
    db.execute(
        delete(Enquiry).where(
            or_(Enquiry.id.like(f"{bulk_enq_pfx}%"), Enquiry.client_id.like(f"{bulk_cli_pfx}%"))
        )
    )
    db.execute(delete(Client).where(bulk_cli))

    # Sample clients: PK deletes via db.get/delete can miss detached rows — use SQL and delete
    # children first (clients RESTRICT on enquiries/invoices/quotations).
    if sample_cli:
        db.execute(delete(Invoice).where(Invoice.client_id.in_(sample_cli)))
        db.execute(delete(Quotation).where(Quotation.client_id.in_(sample_cli)))
        db.execute(delete(Enquiry).where(Enquiry.client_id.in_(sample_cli)))
        db.execute(delete(Client).where(Client.id.in_(sample_cli)))
    for tid in [_nid("sample_tpl_client_note"), _nid("sample_tpl_quote_client")]:
        r = db.get(EmailTemplate, tid)
        if r:
            db.delete(r)


def _seed_rows_batched(
    db: Session,
    rows: list,
    model_cls: type,
    stage_fn,
    write_cls: type,
) -> int:
    """Stage many rows with periodic flush + one commit (fast demo seed)."""
    inserted = 0
    for row in rows:
        if db.get(model_cls, row.id):
            continue
        raw = {**row.data, "id": row.id}
        if write_cls is EnquiryWrite:
            raw = _enrich_enquiry_demo_payload(raw)
        payload = strip_to_model(raw, write_cls)
        stage_fn(db, payload)
        inserted += 1
        if inserted % BATCH_FLUSH == 0:
            db.flush()
    if inserted:
        db.commit()
    return inserted


def _invalidate_crm_list_caches() -> None:
    from app.crud.list_query import invalidate_list_cache, tenant_list_keys

    for entity in ("clients", "enquiries", "quotations", "invoices", "shipments"):
        invalidate_list_cache(*tenant_list_keys(entity))
    prefix = tenant_cache_prefix()
    for key in (f"{prefix}email-templates:list", f"{prefix}settings:brevo"):
        cache_delete(key)
    from app.services.app_shell_cache import invalidate_app_shell_cache

    invalidate_app_shell_cache()
    from app.redis_cache import cache_invalidate_prefix

    cache_invalidate_prefix(f"{prefix}reports:")
    from app.crud.user_list import invalidate_user_list_caches

    invalidate_user_list_caches()
    try:
        from app.database import migration_engine
        from app.services.report_views import refresh_report_materialized_views

        refresh_report_materialized_views(migration_engine, concurrent=False)
    except Exception:
        pass


def demo_data_status(db: Session) -> dict:
    marker = db.get(DemoSeedMarker, _seed_tid())
    ver = marker.sample_data_version if marker else None
    return {"installed": ver == VERSION, "version": ver}


def seed_demo_data(
    db: Session,
    *,
    replace: bool = False,
    code_conventions: dict[str, Any] | None = None,
    code_counters: dict[str, Any] | None = None,
) -> dict:
    """
    Insert curated sample_* rows plus bulk_* rows (BULK_COUNT per clients/enquiries/quotations/invoices),
    with sales and pricing work distributed across all demo staff users.
    email templates, and merged brevo/ui hints. If already installed and replace is False, returns ok=False.

    ``enquiryId`` / ``quoteId`` / ``invoiceId`` on seeded CRM rows follow the same rules as the UI document
    numbering settings (optional ``code_conventions`` / ``code_counters`` from the client; otherwise defaults).

    Non-default tenants namespace CRM/staff ids as ``{slug}_…`` so multiple tenants can hold full demos.
    """
    begin_demo_seed_namespace(db)
    try:
        return _seed_demo_data_impl(
            db,
            replace=replace,
            code_conventions=code_conventions,
            code_counters=code_counters,
        )
    finally:
        end_demo_seed_namespace()


def _seed_demo_data_impl(
    db: Session,
    *,
    replace: bool = False,
    code_conventions: dict[str, Any] | None = None,
    code_counters: dict[str, Any] | None = None,
) -> dict:
    marker = db.get(DemoSeedMarker, _seed_tid())

    if marker and marker.sample_data_version == VERSION and not replace:
        staff_created = _commit_demo_staff_users(db)
        portal_ensured = _ensure_portal_users_for_seeded_clients(db)
        showcase = _ensure_staff_showcase_enquiries(db)
        shipments_ensured = _ensure_demo_shipments_for_invoices(db)
        _ensure_demo_print_branding(db)
        _enrich_demo_shipments_carrier_refs(db)
        db.commit()
        return {
            "ok": False,
            "installed": True,
            "detail": "Demo data already installed. Use replace=true to refresh.",
            "staffUsersCreated": staff_created,
            "portalUsersEnsured": portal_ensured,
            "staffShowcaseEnquiriesInserted": showcase,
            "shipmentsEnsured": shipments_ensured,
        }

    if replace or not marker:
        _delete_samples(db)
        db.commit()

    staff_created = _commit_demo_staff_users(db)

    alloc = CodeAllocator.from_settings(code_conventions, code_counters)
    sample_q_rows = _quotations(alloc)
    bulk_q_rows = _bulk_quotations(alloc)
    quote_display_by_pk = {r.id: r.data["quoteId"] for r in sample_q_rows}

    for row in _clients():
        if db.get(Client, row.id):
            continue
        client_crud.create_client(db, strip_to_model({**row.data, "id": row.id}, ClientWrite))

    _seed_rows_batched(db, _bulk_clients(), Client, client_crud.stage_client, ClientWrite)
    _seed_rows_batched(db, _enquiries(alloc), Enquiry, enquiry_crud.stage_enquiry, EnquiryWrite)
    _seed_rows_batched(db, _bulk_enquiries(alloc), Enquiry, enquiry_crud.stage_enquiry, EnquiryWrite)
    _seed_rows_batched(db, sample_q_rows, Quotation, quotation_crud.stage_quotation, QuotationWrite)
    _seed_rows_batched(db, bulk_q_rows, Quotation, quotation_crud.stage_quotation, QuotationWrite)

    def _stage_invoice_no_shipment(db_sess: Session, payload: InvoiceWrite) -> str:
        return invoice_crud.stage_invoice(db_sess, payload, ensure_shipment=False)

    _seed_rows_batched(
        db,
        _invoices(alloc, quote_display_by_pk),
        Invoice,
        _stage_invoice_no_shipment,
        InvoiceWrite,
    )
    _seed_rows_batched(
        db,
        _bulk_invoices(bulk_q_rows, alloc),
        Invoice,
        _stage_invoice_no_shipment,
        InvoiceWrite,
    )

    for s in _settings_brevo_ui():
        if s.key == "brevo":
            _apply_demo_brevo_settings(db, s.data)
        else:
            _apply_demo_ui_settings(db, s.data)
        db.flush()

    for row in _templates():
        if db.get(EmailTemplate, row.id):
            continue
        email_crud.create_template(db, strip_to_model({**row.data, "id": row.id}, EmailTemplateWrite))

    m = db.get(DemoSeedMarker, _seed_tid())
    if not m:
        m = DemoSeedMarker(tenant_id=_seed_tid())
        db.add(m)
    m.sample_data_version = VERSION
    staff_created += _commit_demo_staff_users(db)
    portal_ensured = _ensure_portal_users_for_seeded_clients(db)
    shipments_ensured = _ensure_demo_shipments_for_invoices(db)
    _ensure_demo_print_branding(db)
    _enrich_demo_shipments_carrier_refs(db)
    db.commit()
    _invalidate_crm_list_caches()
    return {
        "ok": True,
        "installed": True,
        "replaced": replace,
        "staffUsersCreated": staff_created,
        "portalUsersEnsured": portal_ensured,
        "shipmentsEnsured": shipments_ensured,
    }


def remove_demo_data(db: Session) -> dict:
    """Remove all sample_* CRM rows and the demo marker; does not remove real user data."""
    begin_demo_seed_namespace(db)
    try:
        _delete_samples(db)
        m = db.get(DemoSeedMarker, _seed_tid())
        if m:
            m.sample_data_version = None
        db.commit()
        _invalidate_crm_list_caches()
        return {"ok": True, "installed": False}
    finally:
        end_demo_seed_namespace()


def _clients():
    return [
        ClientRow(
            id="sample_cli_acme",
            data={
                "clientName": "Acme Logistics Partner",
                "companyName": "Acme Freight Ltd",
                "email": "ops@acmefreight.example",
                "phone": "+1-415-555-0100",
                "alternatePhone": "+1-415-555-0101",
                "address": "14 Export Zone, Whitefield",
                "city": "Bengaluru",
                "state": "KA",
                "country": "IN",
                "gstTaxId": "29BBBBB0000B1ZP",
                "industry": "Retail / e-commerce",
                "contactPersonName": "Jordan Lee",
                "contactPersonRole": "Logistics Manager",
                "contactPersonEmail": "jordan@acmefreight.example",
                "notes": "Prefers morning pickups; high volume peak Q4.",
                "status": "Active",
                "createdAt": LAST_WEEK,
                "logoUrl": dicebear_company_logo("Acme Freight Ltd"),
                "logoAlt": "Acme Freight Ltd logo",
            },
        ),
        ClientRow(
            id="sample_cli_globex",
            data={
                "clientName": "Globex EU",
                "companyName": "Globex Corporation BV",
                "email": "import@globex.example",
                "phone": "+31-20-555-0199",
                "address": "Keizersgracht 100",
                "city": "Amsterdam",
                "state": "",
                "country": "NL",
                "gstTaxId": "27CCCCC0000C1ZK",
                "industry": "Manufacturing",
                "contactPersonName": "Elena Vogel",
                "contactPersonRole": "Supply Chain",
                "contactPersonEmail": "elena@globex.example",
                "notes": "Incoterms usually DAP Rotterdam.",
                "status": "Active",
                "createdAt": LAST_WEEK,
                "logoUrl": dicebear_company_logo("Globex Corporation BV"),
                "logoAlt": "Globex Corporation BV logo",
            },
        ),
        ClientRow(
            id="sample_cli_initech",
            data={
                "clientName": "Initech Supplies",
                "companyName": "Initech GmbH",
                "email": "warehouse@initech.example",
                "phone": "+49-89-555-0142",
                "city": "Munich",
                "country": "DE",
                "contactPersonName": "Samir Nagheenanajar",
                "contactPersonEmail": "samir@initech.example",
                "status": "Inactive",
                "notes": "Account on hold — credit review.",
                "createdAt": YESTERDAY,
                "logoUrl": dicebear_company_logo("Initech GmbH"),
                "logoAlt": "Initech GmbH logo",
            },
        ),
        ClientRow(
            id="sample_cli_wayne",
            data={
                "clientName": "Wayne Enterprises",
                "companyName": "Wayne Enterprises Inc",
                "email": "logistics@wayneenterprises.example",
                "phone": "+1-212-555-0180",
                "address": "1 Wayne Tower",
                "city": "Gotham",
                "state": "NY",
                "country": "US",
                "industry": "Conglomerate",
                "contactPersonName": "Lucius Fox",
                "contactPersonRole": "VP Operations",
                "contactPersonEmail": "lfox@wayneenterprises.example",
                "status": "Active",
                "createdAt": NOW,
                "logoUrl": dicebear_company_logo("Wayne Enterprises Inc"),
                "logoAlt": "Wayne Enterprises Inc logo",
            },
        ),
    ]


_SHOWCASE_CLIENTS: tuple[tuple[str, str, str, str], ...] = (
    ("sample_cli_acme", "Acme Logistics Partner", "Jordan Lee", "jordan@acmefreight.example"),
    ("sample_cli_globex", "Globex Corporation BV", "Elena Vogel", "elena@globex.example"),
    ("sample_cli_initech", "Initech Systems", "Bill Lumbergh", "bill@initech.example"),
    ("sample_cli_wayne", "Wayne Enterprises Inc", "Lucius Fox", "lfox@wayneenterprises.example"),
)


def _showcase_enquiry_for_staff(
    spec: DemoStaffSpec,
    idx: int,
    *,
    service: str,
    mode: str,
    status: str,
    priority: str,
    origin_city: str,
    origin_country: str,
    dest_city: str,
    dest_country: str,
    commodity: str,
    currency: str,
) -> EnquiryRow:
    """One curated enquiry owned by ``spec`` (sales and/or pricing assignments)."""
    cid, company, contact, contact_email = _SHOWCASE_CLIENTS[idx % len(_SHOWCASE_CLIENTS)]
    pricing_pool = list(demo_pricing_user_ids())
    sales_pool = list(demo_staff_ids_for_role("sales")) or [namespaced_staff_id("u_sales")]

    if spec.role == "pricing":
        sales_id = sales_pool[idx % len(sales_pool)] if sales_pool else namespaced_staff_id("u_sales")
        pricing_ids = [namespaced_staff_id(spec.id)]
    elif spec.role in ("admin", "boss", "sales"):
        sales_id = namespaced_staff_id(spec.id)
        pricing_ids = (
            [pricing_pool[idx % len(pricing_pool)]]
            if pricing_pool
            else []
        )
        if spec.role == "sales" and len(pricing_pool) > 1:
            pricing_ids = [pricing_pool[idx % len(pricing_pool)], pricing_pool[(idx + 1) % len(pricing_pool)]]
    else:
        sales_id = namespaced_staff_id("u_sales")
        pricing_ids = []

    sales_name = demo_staff_display(sales_id)["name"]
    line_id = f"li_staff_{spec.id}"
    line_items = [
        {
            "id": line_id,
            "description": f"{service.title()} — {spec.name}",
            "quantity": 1,
            "assignedPricingUserIds": pricing_ids,
        }
    ]
    pricing_by_user = _build_pricing_by_user(
        f"staff_{spec.id}",
        line_items,
        pricing_ids,
        currency,
        status=status,
        seed=9000 + idx,
    )
    return EnquiryRow(
        id=f"sample_enq_staff_{spec.id}",
        data={
            "inquiryDate": YESTERDAY if idx % 2 else NOW,
            "status": status,
            "serviceType": service,
            "modeType": mode,
            "priority": priority,
            "originCountry": origin_country,
            "originCity": origin_city,
            "destCountry": dest_country,
            "destCity": dest_city,
            "commodityDescription": commodity,
            "currency": currency,
            "clientId": cid,
            "customerCompanyName": company,
            "contactPerson": contact,
            "contactEmail": contact_email,
            "assignedSalesUserId": sales_id,
            "salesPersonAssigned": sales_name,
            "internalNotes": (
                f"Demo showcase for {spec.email} — log in as this user to see assigned work."
            ),
            "lineItems": line_items,
            "assignedPricingUserIds": pricing_ids,
            "pricingByUser": pricing_by_user,
            "createdAt": NOW,
        },
    )


def _staff_showcase_enquiry_rows(alloc: CodeAllocator) -> list[EnquiryRow]:
    """Curated rows so each staff role has obvious inbox work after demo seed."""
    rows: list[EnquiryRow] = [
        EnquiryRow(
            id="sample_enq_admin_pipeline",
            data={
                "inquiryDate": YESTERDAY,
                "status": "In Progress",
                "serviceType": "air",
                "modeType": "Express",
                "priority": "Normal",
                "originCountry": "US",
                "originCity": "Boston",
                "destCountry": "GB",
                "destCity": "London",
                "commodityDescription": "Admin-owned pipeline — lab instruments",
                "currency": "USD",
                "clientId": "sample_cli_initech",
                "customerCompanyName": "Initech Systems",
                "contactPerson": "Bill Lumbergh",
                "contactEmail": "bill@initech.example",
                "assignedSalesUserId": "u_admin",
                "salesPersonAssigned": "Admin User",
                "internalNotes": "Demo showcase — log in as admin@demo.com to see this enquiry on your pipeline.",
                "lineItems": [
                    {
                        "id": "li_admin_1",
                        "description": "BOS→LHR air — admin sales owner",
                        "quantity": 1,
                        "assignedPricingUserIds": ["u_pricing1"],
                    }
                ],
                "assignedPricingUserIds": ["u_pricing1"],
                "pricingByUser": {
                    "u_pricing1": {
                        "li_admin_1": [
                            {
                                "id": "pq_admin_p1",
                                "label": "Option A — BOS→LHR air",
                                "amount": 4200,
                                "currency": "USD",
                            }
                        ]
                    }
                },
                "createdAt": NOW,
            },
        ),
        EnquiryRow(
            id="sample_enq_pricing1_queue",
            data={
                "inquiryDate": NOW,
                "status": "Quoted",
                "serviceType": "sea",
                "modeType": "LCL",
                "priority": "High",
                "originCountry": "VN",
                "originCity": "Ho Chi Minh City",
                "destCountry": "US",
                "destCity": "Los Angeles",
                "commodityDescription": "Pricing Team primary queue — LCL textiles",
                "currency": "USD",
                "clientId": "sample_cli_acme",
                "customerCompanyName": "Acme Logistics Partner",
                "contactPerson": "Jordan Lee",
                "contactEmail": "jordan@acmefreight.example",
                "assignedSalesUserId": "u_sales",
                "salesPersonAssigned": "Sales Rep",
                "internalNotes": "Demo showcase — pricing@demo.com should see quotes to prepare on this enquiry.",
                "lineItems": [
                    {
                        "id": "li_p1_1",
                        "description": "SGN→LAX LCL — pricing1 only",
                        "quantity": 1,
                        "assignedPricingUserIds": ["u_pricing1"],
                    }
                ],
                "assignedPricingUserIds": ["u_pricing1"],
                "pricingByUser": {
                    "u_pricing1": {
                        "li_p1_1": [
                            {
                                "id": "pq_p1_a",
                                "label": "Option A — SGN→LAX LCL",
                                "amount": 3100,
                                "currency": "USD",
                            },
                            {
                                "id": "pq_p1_b",
                                "label": "Option B — SGN→LAX LCL",
                                "amount": 3450,
                                "currency": "USD",
                            },
                        ]
                    }
                },
                "createdAt": NOW,
            },
        ),
        EnquiryRow(
            id="sample_enq_pricing2_queue",
            data={
                "inquiryDate": NOW,
                "status": "In Progress",
                "serviceType": "road",
                "modeType": "FTL",
                "priority": "Normal",
                "originCountry": "DE",
                "originCity": "Hamburg",
                "destCountry": "PL",
                "destCity": "Warsaw",
                "commodityDescription": "Pricing Analyst queue — FTL automotive parts",
                "currency": "EUR",
                "clientId": "sample_cli_globex",
                "customerCompanyName": "Globex Corporation BV",
                "contactPerson": "Elena Vogel",
                "contactEmail": "elena@globex.example",
                "assignedSalesUserId": "u_boss",
                "salesPersonAssigned": "Management (Boss)",
                "internalNotes": "Demo showcase — pricing2@demo.com owns line pricing on this enquiry.",
                "lineItems": [
                    {
                        "id": "li_p2_1",
                        "description": "HAM→WAW FTL — pricing2 only",
                        "quantity": 1,
                        "assignedPricingUserIds": ["u_pricing2"],
                    }
                ],
                "assignedPricingUserIds": ["u_pricing2"],
                "pricingByUser": {
                    "u_pricing2": {
                        "li_p2_1": [
                            {
                                "id": "pq_p2_a",
                                "label": "Option A — HAM→WAW FTL",
                                "amount": 2800,
                                "currency": "EUR",
                            }
                        ]
                    }
                },
                "createdAt": NOW,
            },
        ),
    ]
    _extra_specs = (
        ("u_admin_ops", "air", "Express", "In Progress", "Normal", "Singapore", "SG", "Sydney", "AU", "Ops lane — admin pipeline", "USD"),
        ("u_sales_apac", "sea", "FCL", "New", "High", "Shanghai", "CN", "Singapore", "SG", "APAC export FCL — Mei Chen", "USD"),
        ("u_sales_emea", "road", "FTL", "Quoted", "Normal", "Paris", "FR", "Berlin", "DE", "EMEA FTL — James Okafor", "EUR"),
        ("u_sales_amer", "air", "Express", "In Progress", "High", "Miami", "US", "São Paulo", "BR", "Americas air express — Sofia Rivera", "USD"),
        ("u_pricing_apac", "sea", "LCL", "Quoted", "Normal", "Busan", "KR", "Melbourne", "AU", "APAC LCL pricing queue", "USD"),
        ("u_pricing_emea", "air", "Standard", "In Progress", "High", "Amsterdam", "NL", "Dubai", "AE", "EMEA air pricing queue", "EUR"),
        ("u_pricing_amer", "road", "LTL", "Quoted", "Normal", "Chicago", "US", "Toronto", "CA", "Americas LTL pricing queue", "USD"),
        ("u_boss_regional", "multimodal", "FCL", "In Progress", "Critical", "Rotterdam", "NL", "Chicago", "US", "Regional oversight — multimodal", "USD"),
    )
    for idx, spec in enumerate(DEMO_SEED_EXTRA_STAFF):
        cfg = next((c for c in _extra_specs if c[0] == spec.id), None)
        if not cfg:
            continue
        _, svc, mode, st, pri, oc, oct, dc, dct, comm, cur = cfg
        rows.append(
            _showcase_enquiry_for_staff(
                spec,
                idx,
                service=svc,
                mode=mode,
                status=st,
                priority=pri,
                origin_city=oc,
                origin_country=oct,
                dest_city=dc,
                dest_country=dct,
                commodity=comm,
                currency=cur,
            )
        )
    for r in rows:
        r.data["enquiryId"] = alloc.allocate("enquiry")
    return rows


def _ensure_staff_showcase_enquiries(db: Session) -> int:
    """Insert role-specific sample enquiries when upgrading demo data without full replace."""
    alloc = CodeAllocator.from_settings(None, None)
    inserted = 0
    for row in _staff_showcase_enquiry_rows(alloc):
        if db.get(Enquiry, row.id):
            continue
        cid = row.data.get("clientId")
        if cid and db.get(Client, cid) is None:
            continue
        enquiry_crud.create_enquiry(db, strip_to_model({**row.data, "id": row.id}, EnquiryWrite))
        inserted += 1
    return inserted


def _enquiries(alloc: CodeAllocator) -> list[EnquiryRow]:
    rows: list[EnquiryRow] = [
        EnquiryRow(
            id="sample_enq_new_air",
            data={
                "inquiryDate": YESTERDAY,
                "enquiryTemplate": "air_export",
                "salesChannel": "sales",
                "source": "email",
                "status": "New",
                "serviceType": "air",
                "modeType": "Express",
                "shipmentType": "export",
                "incoterms": "FOB",
                "priority": "High",
                "originCountry": "US",
                "originState": "IL",
                "originCity": "Chicago",
                "originPortCode": "ORD",
                "pickupType": "door",
                "pickupAddress": "2200 Cargo Rd, Dock 4, Elk Grove Village, IL 60007",
                "destCountry": "DE",
                "destState": "HE",
                "destCity": "Frankfurt",
                "destPortCode": "FRA",
                "deliveryType": "port",
                "deliveryAddress": "Frankfurt Cargo Center, Gate B12, 60549 Frankfurt",
                "commodityDescription": "Electronics — high value, temp controlled",
                "description": "2 pallets sensors",
                "hsCode": "8542.33",
                "cargoCategory": "fragile",
                "packagingType": "pallets",
                "numPackages": 10,
                "dimLengthCm": 120,
                "dimWidthCm": 100,
                "dimHeightCm": 145,
                "dimensionsDescription": "2 Euro pallets stackable; do not tilt",
                "grossWeightKg": 420,
                "netWeightKg": 395,
                "volumeCbm": 3.2,
                "weightPerPackageKg": 42,
                "cargoReadiness": NEXT_WEEK,
                "enquiryRemarks": "Demo: TSA known-shipper; dry ice not required.",
                "requiredSchedule": "Must arrive before plant shutdown Friday",
                "dangerousGoods": "no",
                "tempControlRequired": "yes",
                "tempRange": "+15°C to +25°C",
                "specialHandling": "Security escort at origin; photo POD required",
                "airChargeableWeightKg": 580,
                "airIataCode": "FWB pending",
                "airPreferredAirline": "LH / UA",
                "airTransitTimeReq": "48h door-to-airport",
                "airAwbType": "house",
                "readyDate": NEXT_WEEK,
                "pickupDate": NEXT_WEEK,
                "expectedDeliveryDate": (date.today() + timedelta(days=14)).isoformat(),
                "deadlineSla": (date.today() + timedelta(days=3)).isoformat(),
                "targetBudget": 8500,
                "currency": "USD",
                "paymentTerms": "Net 30",
                "paymentCollectMode": "prepaid",
                "attachHasInvoice": True,
                "attachHasPackingList": True,
                "attachHasMsds": False,
                "attachOtherNotes": "Packing list v3 on file",
                "assignedSalesUserId": "u_sales",
                "salesPersonAssigned": "Sales Rep",
                "branchLocation": "Chicago ORD",
                "internalNotes": "Demo seed — VIP lane if space tight",
                "followUpDate": (date.today() + timedelta(days=2)).isoformat(),
                "enquiryReceivedAt": f"{YESTERDAY}T10:30",
                "quoteSentAt": "",
                "linkedQuotationId": "",
                "customerCompanyName": "Acme Freight Ltd",
                "contactPerson": "Jordan Lee",
                "contactEmail": "jordan@acmefreight.example",
                "contactPhone": "+1-415-555-0100",
                "gstTaxId": "29BBBBB0000B1ZP",
                "customerType": "shipper",
                "clientId": "sample_cli_acme",
                "lineItems": [
                    {
                        "id": "li_enq_air_1",
                        "description": "Air freight ORD→FRA express",
                        "quantity": 1,
                        "assignedPricingUserIds": ["u_pricing1"],
                    }
                ],
                "assignedPricingUserIds": ["u_pricing1"],
                "pricingByUser": {
                    "u_pricing1": {
                        "li_enq_air_1": [
                            {
                                "id": "pq_air_p1_a",
                                "label": "Option A — Air freight ORD→FRA express",
                                "amount": 7200,
                                "currency": "USD",
                            },
                            {
                                "id": "pq_air_p1_b",
                                "label": "Option B — Air freight ORD→FRA express",
                                "amount": 8100,
                                "currency": "USD",
                            },
                        ],
                    },
                },
                "cargoLines": [
                    {
                        "id": "cargo_air_1",
                        "description": "Temp-controlled sensors — Lot A",
                        "packagingType": "pallets",
                        "quantity": 2,
                        "grossWeightKg": 210,
                        "volumeCbm": 1.6,
                        "dimensionsCm": "120×100×145",
                    },
                    {
                        "id": "cargo_air_2",
                        "description": "Spare controllers — Lot B",
                        "packagingType": "cartons",
                        "quantity": 8,
                        "grossWeightKg": 210,
                        "volumeCbm": 1.6,
                        "dimensionsCm": "80×60×40",
                    },
                ],
                "additionalServiceTags": ["Cargo Insurance", "Inland Transport Origin"],
                "routePolText": "ORD / Chicago",
                "routePodText": "FRA / Frankfurt",
                "enquiryValidUntil": NEXT_WEEK,
                "declaredValueUsd": 120000,
                "insuranceRequired": "yes",
                "customsClearanceOrigin": "no",
                "customsClearanceDestination": "no",
                "createdAt": NOW,
            },
        ),
        EnquiryRow(
            id="sample_enq_sea_progress",
            data={
                "inquiryDate": LAST_WEEK,
                "enquiryTemplate": "sea_import",
                "salesChannel": "corporate",
                "source": "referral",
                "status": "In Progress",
                "serviceType": "sea",
                "modeType": "FCL",
                "shipmentType": "import",
                "incoterms": "CIF",
                "priority": "Normal",
                "originCountry": "CN",
                "originState": "Shanghai",
                "originCity": "Shanghai",
                "originPortCode": "CNSHA",
                "pickupType": "port",
                "pickupAddress": "Yangshan Phase 3 CY — booking ref DEMO-SEA-01",
                "destCountry": "NL",
                "destState": "South Holland",
                "destCity": "Rotterdam",
                "destPortCode": "NLRTM",
                "deliveryType": "door",
                "deliveryAddress": "Globex DC, Botlekweg 12, 3197 KV Botlek",
                "commodityDescription": "Furniture — 40HC dry",
                "description": "1×40HC household goods",
                "hsCode": "9403.60",
                "cargoCategory": "general",
                "packagingType": "cartons",
                "numPackages": 240,
                "dimLengthCm": 1203,
                "dimWidthCm": 235,
                "dimHeightCm": 259,
                "dimensionsDescription": "Stuffed 40HC; max gross 28t",
                "grossWeightKg": 18500,
                "netWeightKg": 17200,
                "volumeCbm": 67,
                "grossWeightTons": 18.5,
                "cargoReadiness": YESTERDAY,
                "enquiryRemarks": "Demo: VGM submitted; prefer MSC or Maersk line",
                "requiredSchedule": "ETA RTM window +/− 5 days acceptable",
                "dangerousGoods": "no",
                "insuranceRequired": "no",
                "customsClearanceOrigin": "no",
                "customsClearanceDestination": "yes",
                "specialHandling": "Lift-off at consignee with tail-lift truck",
                "seaContainerType": "40HC",
                "seaContainerCount": 1,
                "seaLoadType": "FCL",
                "seaShippingLinePreference": "MSC / Maersk",
                "seaFreeDaysRequired": "14 combined",
                "seaPortCutoffDate": NEXT_WEEK,
                "readyDate": YESTERDAY,
                "pickupDate": YESTERDAY,
                "expectedDeliveryDate": (date.today() + timedelta(days=21)).isoformat(),
                "deadlineSla": (date.today() + timedelta(days=10)).isoformat(),
                "targetBudget": 18500,
                "expectedValue": 18500,
                "currency": "EUR",
                "paymentTerms": "Net 45",
                "paymentCollectMode": "collect",
                "attachHasInvoice": True,
                "attachHasPackingList": True,
                "attachHasMsds": False,
                "attachOtherNotes": "HS photos in shared drive /demo/sea",
                "assignedSalesUserId": "u_sales",
                "salesPersonAssigned": "Sales Rep",
                "branchLocation": "Rotterdam gateway",
                "internalNotes": "Demo seed — customs broker: Demo Brokers BV",
                "followUpDate": NOW,
                "enquiryReceivedAt": f"{LAST_WEEK}T08:15",
                "quoteSentAt": f"{YESTERDAY}T16:00",
                "customerCompanyName": "Globex Corporation BV",
                "contactPerson": "Elena Vogel",
                "contactEmail": "elena@globex.example",
                "contactPhone": "+31-20-555-0199",
                "gstTaxId": "NL123456789B01",
                "customerType": "consignee",
                "clientId": "sample_cli_globex",
                "lineItems": [
                    {
                        "id": "li_sea_1",
                        "description": "Ocean FCL SHA→RTM",
                        "quantity": 1,
                        "assignedPricingUserIds": ["u_pricing1", "u_pricing2"],
                    },
                    {
                        "id": "li_sea_2",
                        "description": "Destination trucking",
                        "quantity": 1,
                        "assignedPricingUserIds": ["u_pricing2"],
                    },
                ],
                "assignedPricingUserIds": ["u_pricing1", "u_pricing2"],
                "pricingByUser": {
                    "u_pricing1": {
                        "li_sea_1": [
                            {
                                "id": "pq_sea_p1_a",
                                "label": "Option A — Ocean FCL SHA→RTM",
                                "amount": 8990,
                                "currency": "EUR",
                            },
                            {
                                "id": "pq_sea_p1_b",
                                "label": "Option B — Ocean FCL SHA→RTM",
                                "amount": 9780,
                                "currency": "EUR",
                            },
                        ],
                        "li_sea_2": [
                            {
                                "id": "pq_sea_p1_l2",
                                "label": "Option A — Destination trucking",
                                "amount": 450,
                                "currency": "EUR",
                            },
                        ],
                    },
                    "u_pricing2": {
                        "li_sea_1": [
                            {
                                "id": "pq_sea_p2_a",
                                "label": "Option A — Ocean FCL SHA→RTM",
                                "amount": 9200,
                                "currency": "EUR",
                            },
                        ],
                        "li_sea_2": [
                            {
                                "id": "pq_sea_p2_l2",
                                "label": "Option A — Destination trucking",
                                "amount": 389,
                                "currency": "EUR",
                            },
                        ],
                    },
                },
                "cargoLines": [
                    {
                        "id": "cargo_sea_1",
                        "description": "Furniture — 40HC consolidated",
                        "packagingType": "cartons",
                        "quantity": 1,
                        "grossWeightKg": 18500,
                        "volumeCbm": 67,
                        "dimensionsCm": "40HC internal",
                    }
                ],
                "additionalServiceTags": ["Customs Clearance (Dest.)", "Inland Transport Dest."],
                "routePolText": "CNSHA / Shanghai",
                "routePodText": "NLRTM / Rotterdam",
                "enquiryValidUntil": (date.today() + timedelta(days=20)).isoformat(),
                "declaredValueUsd": 95000,
                "createdAt": YESTERDAY,
            },
        ),
        EnquiryRow(
            id="sample_enq_road_quoted",
            data={
                "inquiryDate": LAST_WEEK,
                "enquiryTemplate": "others",
                "salesChannel": "sales",
                "source": "call",
                "status": "Quoted",
                "serviceType": "road",
                "modeType": "FTL",
                "shipmentType": "domestic",
                "incoterms": "DAP",
                "priority": "Low",
                "originCountry": "DE",
                "originState": "Bavaria",
                "originCity": "Munich",
                "originPortCode": "",
                "pickupType": "door",
                "pickupAddress": "Initech Werk 3, Industriestr. 88, 80999 Munich",
                "destCountry": "DE",
                "destState": "Berlin",
                "destCity": "Berlin",
                "deliveryType": "door",
                "deliveryAddress": "Initech Berlin Hub, Am Borsigturm 1, 13507 Berlin",
                "commodityDescription": "Industrial parts — machined housings",
                "description": "FTL sealed, 13.6m tautliner",
                "hsCode": "8481.80",
                "cargoCategory": "general",
                "packagingType": "pallets",
                "numPackages": 18,
                "dimLengthCm": 1360,
                "dimWidthCm": 245,
                "dimHeightCm": 270,
                "dimensionsDescription": "13.6m EU trailer; 22 pallets max; strap at 4 points",
                "grossWeightKg": 12400,
                "netWeightKg": 11800,
                "volumeCbm": 82,
                "cargoReadiness": NOW,
                "enquiryRemarks": "Demo: ADR exempt; tail-lift not required",
                "requiredSchedule": "Night gate delivery 22:00–04:00 only",
                "roadVehicleType": "Tautliner 13.6m",
                "roadLoadType": "full",
                "roadRoutePreference": "A9 → A70 → A9; avoid Sunday HGV ban corridors",
                "roadTransitDays": 2,
                "roadTollPermitNotes": "DE Euro 6 truck class OK",
                "readyDate": NOW,
                "pickupDate": NEXT_WEEK,
                "expectedDeliveryDate": (date.today() + timedelta(days=5)).isoformat(),
                "targetBudget": 4200,
                "currency": "EUR",
                "paymentTerms": "Net 14",
                "paymentCollectMode": "prepaid",
                "attachHasInvoice": False,
                "attachHasPackingList": True,
                "attachHasMsds": False,
                "attachOtherNotes": "",
                "assignedSalesUserId": "u_boss",
                "salesPersonAssigned": "Management (Boss)",
                "branchLocation": "Munich road desk",
                "internalNotes": "Demo seed — carrier: Demo Road GmbH",
                "followUpDate": NOW,
                "enquiryReceivedAt": f"{LAST_WEEK}T11:00",
                "customerCompanyName": "Initech GmbH",
                "contactPerson": "Samir Nagheenanajar",
                "contactEmail": "samir@initech.example",
                "contactPhone": "+49-89-555-0142",
                "customerType": "shipper",
                "clientId": "sample_cli_initech",
                "lineItems": [
                    {
                        "id": "li_road_1",
                        "description": "FTL direct Munich–Berlin",
                        "quantity": 1,
                        "assignedPricingUserIds": ["u_pricing2"],
                    }
                ],
                "assignedPricingUserIds": ["u_pricing2"],
                "pricingByUser": {
                    "u_pricing2": {
                        "li_road_1": [
                            {
                                "id": "pq_road_p2_a",
                                "label": "Option A — FTL direct Munich–Berlin",
                                "amount": 3980,
                                "currency": "EUR",
                            },
                            {
                                "id": "pq_road_p2_b",
                                "label": "Option B — FTL direct Munich–Berlin",
                                "amount": 4150,
                                "currency": "EUR",
                            },
                        ],
                    },
                },
                "cargoLines": [
                    {
                        "id": "cargo_road_1",
                        "description": "Machined housings — batch R-2403",
                        "packagingType": "pallets",
                        "quantity": 18,
                        "grossWeightKg": 12400,
                        "volumeCbm": 82,
                        "dimensionsCm": "13.6m TL",
                    }
                ],
                "additionalServiceTags": ["Inland Transport Origin", "Palletization"],
                "routePolText": "DEHAM",
                "routePodText": "DEBER",
                "enquiryValidUntil": NEXT_WEEK,
                "declaredValueUsd": 28000,
                "insuranceRequired": "no",
                "customsClearanceOrigin": "no",
                "customsClearanceDestination": "no",
                "createdAt": LAST_WEEK,
            },
        ),
        EnquiryRow(
            id="sample_enq_closed",
            data={
                "inquiryDate": LAST_WEEK,
                "enquiryTemplate": "sea_import",
                "salesChannel": "sales",
                "source": "website",
                "status": "Closed",
                "serviceType": "multimodal",
                "modeType": "LCL",
                "shipmentType": "import",
                "incoterms": "DAP",
                "priority": "Normal",
                "originCountry": "SG",
                "originCity": "Singapore",
                "originPortCode": "SGSIN",
                "pickupType": "port",
                "pickupAddress": "PSA Terminal — demo booking CLOSED-2299",
                "destCountry": "US",
                "destState": "CA",
                "destCity": "Los Angeles",
                "destPortCode": "USLAX",
                "deliveryType": "door",
                "deliveryAddress": "Wayne Enterprises receiving, Long Beach, CA 90802",
                "commodityDescription": "Spare parts — closed won",
                "description": "LCL co-load + last-mile",
                "hsCode": "8708.99",
                "cargoCategory": "general",
                "packagingType": "cartons",
                "numPackages": 44,
                "grossWeightKg": 2100,
                "netWeightKg": 1980,
                "volumeCbm": 18.4,
                "dimensionsDescription": "2.4m max height on skid",
                "enquiryRemarks": "Demo: closed opportunity — keep for history",
                "seaContainerType": "40HC",
                "seaContainerCount": 0,
                "seaLoadType": "LCL",
                "seaShippingLinePreference": "Any",
                "readyDate": LAST_WEEK,
                "targetBudget": 11200,
                "currency": "USD",
                "paymentTerms": "Prepaid",
                "paymentCollectMode": "prepaid",
                "assignedSalesUserId": "u_admin",
                "salesPersonAssigned": "Admin User",
                "internalNotes": "Demo seed — archived lane SIN→LAX",
                "customerCompanyName": "Wayne Enterprises Inc",
                "contactPerson": "Lucius Fox",
                "contactEmail": "lfox@wayneenterprises.example",
                "contactPhone": "+1-212-555-0180",
                "customerType": "consignee",
                "clientId": "sample_cli_wayne",
                "lineItems": [{"id": "li_old_1", "description": "LCL + drayage", "quantity": 1, "assignedPricingUserIds": []}],
                "assignedPricingUserIds": [],
                "cargoLines": [
                    {
                        "id": "cargo_closed_1",
                        "description": "Spare parts — mixed SKUs",
                        "packagingType": "cartons",
                        "quantity": 44,
                        "grossWeightKg": 2100,
                        "volumeCbm": 18.4,
                        "dimensionsCm": "120×100×200",
                    }
                ],
                "additionalServiceTags": ["Customs Clearance (Dest.)", "Warehousing"],
                "routePolText": "USNYC",
                "routePodText": "DEHAM",
                "enquiryValidUntil": YESTERDAY,
                "declaredValueUsd": 45000,
                "insuranceRequired": "yes",
                "customsClearanceOrigin": "no",
                "customsClearanceDestination": "yes",
                "createdAt": LAST_WEEK,
            },
        ),
        EnquiryRow(
            id="sample_enq_critical",
            data={
                "inquiryDate": NOW,
                "enquiryTemplate": "air_export",
                "salesChannel": "sales",
                "source": "call",
                "status": "In Progress",
                "serviceType": "air",
                "modeType": "Charter",
                "shipmentType": "export",
                "incoterms": "FCA",
                "priority": "Critical",
                "originCountry": "US",
                "originState": "TX",
                "originCity": "Dallas",
                "originPortCode": "DFW",
                "pickupType": "door",
                "pickupAddress": "MedSupply DC, 5000 Freeport Pkwy, Irving, TX 75063",
                "destCountry": "BR",
                "destCity": "São Paulo",
                "destPortCode": "GRU",
                "deliveryType": "port",
                "deliveryAddress": "GRU cargo terminal — consignee pickup",
                "commodityDescription": "Medical supplies — AOG",
                "description": "Charter or part-charter; temp 2–8°C",
                "hsCode": "3002.15",
                "cargoCategory": "perishable",
                "packagingType": "cartons",
                "numPackages": 6,
                "grossWeightKg": 890,
                "netWeightKg": 820,
                "volumeCbm": 4.1,
                "tempControlRequired": "yes",
                "tempRange": "+2°C to +8°C",
                "dangerousGoods": "no",
                "specialHandling": "GDP handling; active logger ID DEMO-LOG-01",
                "airChargeableWeightKg": 1200,
                "airPreferredAirline": "Charter / ACMI",
                "airTransitTimeReq": "< 36h cut-to-delivery",
                "airAwbType": "master",
                "readyDate": NOW,
                "pickupDate": NOW,
                "expectedDeliveryDate": (date.today() + timedelta(days=2)).isoformat(),
                "deadlineSla": (date.today() + timedelta(days=1)).isoformat(),
                "targetBudget": 95000,
                "currency": "USD",
                "paymentTerms": "Immediate wire",
                "paymentCollectMode": "prepaid",
                "enquiryRemarks": "Client requests 24h response SLA.",
                "internalNotes": "Demo seed — escalate to duty manager",
                "followUpDate": NOW,
                "enquiryReceivedAt": f"{NOW}T06:00",
                "assignedSalesUserId": "u_boss",
                "salesPersonAssigned": "Management (Boss)",
                "customerCompanyName": "Wayne Enterprises Inc",
                "contactPerson": "Lucius Fox",
                "contactEmail": "lfox@wayneenterprises.example",
                "contactPhone": "+1-212-555-0180",
                "customerType": "shipper",
                "clientId": "sample_cli_wayne",
                "lineItems": [
                    {
                        "id": "li_crit_1",
                        "description": "Charter capacity DFW→GRU",
                        "quantity": 1,
                        "assignedPricingUserIds": ["u_pricing1", "u_pricing2"],
                    }
                ],
                "assignedPricingUserIds": ["u_pricing1", "u_pricing2"],
                "pricingByUser": {
                    "u_pricing1": {
                        "li_crit_1": [
                            {
                                "id": "pq_crit_p1",
                                "label": "Option A — Charter capacity DFW→GRU",
                                "amount": 88000,
                                "currency": "USD",
                            },
                        ],
                    },
                    "u_pricing2": {
                        "li_crit_1": [
                            {
                                "id": "pq_crit_p2_a",
                                "label": "Option A — Charter capacity DFW→GRU",
                                "amount": 91200,
                                "currency": "USD",
                            },
                            {
                                "id": "pq_crit_p2_b",
                                "label": "Option B — Charter capacity DFW→GRU",
                                "amount": 94500,
                                "currency": "USD",
                            },
                        ],
                    },
                },
                "cargoLines": [
                    {
                        "id": "cargo_crit_1",
                        "description": "Medical cold chain — validated shipper",
                        "packagingType": "cartons",
                        "quantity": 6,
                        "grossWeightKg": 890,
                        "volumeCbm": 4.1,
                        "dimensionsCm": "4× EUR-pallet footprint",
                    }
                ],
                "additionalServiceTags": ["Cargo Insurance", "Customs Clearance (Origin)"],
                "routePolText": "DFW / Dallas",
                "routePodText": "GRU / São Paulo",
                "enquiryValidUntil": (date.today() + timedelta(days=3)).isoformat(),
                "declaredValueUsd": 250000,
                "insuranceRequired": "yes",
                "customsClearanceOrigin": "yes",
                "customsClearanceDestination": "no",
                "createdAt": NOW,
            },
        ),
        *_staff_showcase_enquiry_rows(alloc),
    ]
    for r in rows:
        if "enquiryId" not in r.data:
            r.data["enquiryId"] = alloc.allocate("enquiry")
    return rows


def _quotations(alloc: CodeAllocator) -> list[QuotationRow]:
    rows: list[QuotationRow] = [
        QuotationRow(
            id="sample_q_draft",
            data={
                "clientId": "sample_cli_acme",
                "enquiryId": "sample_enq_new_air",
                "status": "Draft",
                "currency": "USD",
                "discount": 0,
                "items": [{"name": "Air freight (draft)", "quantity": 1, "price": 5000, "taxPercent": 0}],
                "subtotal": 5000,
                "taxTotal": 0,
                "total": 5000,
                "finalAmount": 5000,
                "clientResponseToken": "draft-no-public-link",
                "createdAt": NOW,
            },
        ),
        QuotationRow(
            id="sample_q_sent",
            data={
                "clientId": "sample_cli_acme",
                "enquiryId": "sample_enq_new_air",
                "status": "Sent",
                "currency": "USD",
                "discount": 250,
                "items": [
                    {"name": "Air freight ORD→FRA", "quantity": 1, "price": 7200, "taxPercent": 0},
                    {"name": "Fuel surcharge", "quantity": 1, "price": 400, "taxPercent": 0},
                ],
                "subtotal": 7600,
                "taxTotal": 0,
                "total": 7600,
                "finalAmount": 7350,
                "clientResponseToken": "demo-respond-token-accept",
                "createdAt": YESTERDAY,
            },
        ),
        QuotationRow(
            id="sample_q_accepted",
            data={
                "clientId": "sample_cli_globex",
                "enquiryId": "sample_enq_sea_progress",
                "status": "Accepted",
                "currency": "EUR",
                "discount": 0,
                "items": [{"name": "Ocean FCL + handling", "quantity": 1, "price": 12000, "taxPercent": 0}],
                "subtotal": 12000,
                "taxTotal": 0,
                "total": 12000,
                "finalAmount": 12000,
                "clientResponseToken": "used-token-xyz",
                "clientRespondedAt": YESTERDAY + "T12:00:00Z",
                "clientResponseAction": "Accepted",
                "createdAt": LAST_WEEK,
            },
        ),
        QuotationRow(
            id="sample_q_rejected",
            data={
                "clientId": "sample_cli_initech",
                "enquiryId": "sample_enq_road_quoted",
                "status": "Rejected",
                "currency": "EUR",
                "discount": 0,
                "items": [{"name": "FTL Munich–Berlin", "quantity": 1, "price": 2800, "taxPercent": 19}],
                "subtotal": 2800,
                "taxTotal": 532,
                "total": 3332,
                "finalAmount": 3332,
                "clientResponseToken": "used-token-reject",
                "clientRespondedAt": LAST_WEEK + "T09:00:00Z",
                "clientResponseAction": "Rejected",
                "createdAt": LAST_WEEK,
            },
        ),
        QuotationRow(
            id="sample_q_no_token",
            data={
                "clientId": "sample_cli_wayne",
                "enquiryId": "sample_enq_closed",
                "status": "Sent",
                "currency": "USD",
                "discount": 0,
                "items": [{"name": "Consulting — routing study", "quantity": 1, "price": 1500, "taxPercent": 0}],
                "subtotal": 1500,
                "taxTotal": 0,
                "total": 1500,
                "finalAmount": 1500,
                "createdAt": NOW,
            },
        ),
        QuotationRow(
            id="sample_q_multiline",
            data={
                "clientId": "sample_cli_globex",
                "enquiryId": "sample_enq_sea_progress",
                "status": "Sent",
                "currency": "EUR",
                "discount": 500,
                "items": [
                    {"name": "Ocean base rate", "quantity": 1, "price": 9000, "taxPercent": 0},
                    {"name": "Documentation", "quantity": 1, "price": 150, "taxPercent": 0},
                    {"name": "Customs brokerage", "quantity": 1, "price": 600, "taxPercent": 21},
                ],
                "subtotal": 9750,
                "taxTotal": 126,
                "total": 9876,
                "finalAmount": 9376,
                "clientResponseToken": "demo-respond-token-second",
                "createdAt": NOW,
            },
        ),
    ]
    for r in rows:
        r.data["quoteId"] = alloc.allocate("quotation")
    return rows


def _invoices(alloc: CodeAllocator, quote_display_by_pk: dict[str, str]) -> list[InvoiceRow]:
    rows: list[InvoiceRow] = [
        InvoiceRow(
            id="sample_inv_pending",
            data={
                "clientId": "sample_cli_acme",
                "billingAddress": "Acme Freight Ltd\n14 Export Zone, Whitefield\nBengaluru, KA, IN\nGSTIN: 29BBBBB0000B1ZP",
                "items": [
                    {
                        "name": "Air freight ORD→FRA",
                        "quantity": 1,
                        "price": 7350,
                        "taxPercent": 18,
                        "sac": "996521",
                    }
                ],
                "totalAmount": 8673,
                "paidAmount": 0,
                "dueAmount": 8673,
                "paymentStatus": "Pending",
                "paymentMethod": "Bank transfer",
                "dueDate": NEXT_WEEK,
                "createdAt": NOW,
            },
        ),
        InvoiceRow(
            id="sample_inv_paid",
            data={
                "clientId": "sample_cli_globex",
                "billingAddress": "Globex Corporation BV, Amsterdam, NL",
                "items": [{"name": "Ocean shipment closed", "quantity": 1, "price": 12000, "taxPercent": 0}],
                "totalAmount": 12000,
                "paidAmount": 12000,
                "dueAmount": 0,
                "paymentStatus": "Paid",
                "paymentMethod": "SEPA",
                "dueDate": YESTERDAY,
                "createdAt": LAST_WEEK,
            },
        ),
        InvoiceRow(
            id="sample_inv_overdue",
            data={
                "clientId": "sample_cli_initech",
                "billingAddress": "Initech GmbH, Munich, DE",
                "items": [{"name": "Cancelled job — admin fee", "quantity": 1, "price": 350, "taxPercent": 19}],
                "totalAmount": 416.5,
                "paidAmount": 0,
                "dueAmount": 416.5,
                "paymentStatus": "Overdue",
                "paymentMethod": "Bank transfer",
                "dueDate": OVERDUE,
                "createdAt": OVERDUE,
            },
        ),
        InvoiceRow(
            id="sample_inv_partial",
            data={
                "clientId": "sample_cli_wayne",
                "billingAddress": "Wayne Enterprises, Gotham, NY, US",
                "items": [
                    {"name": "Multimodal bundle", "quantity": 1, "price": 8000, "taxPercent": 0},
                    {"name": "Insurance", "quantity": 1, "price": 200, "taxPercent": 0},
                ],
                "totalAmount": 8200,
                "paidAmount": 4000,
                "dueAmount": 4200,
                "paymentStatus": "Pending",
                "paymentMethod": "Wire",
                "dueDate": NEXT_WEEK,
                "createdAt": YESTERDAY,
            },
        ),
    ]
    for r in rows:
        r.data["invoiceId"] = alloc.allocate("invoice")
        qpk = _sample_invoice_quote_pk().get(r.id)
        if qpk:
            r.data["quoteId"] = quote_display_by_pk[qpk]
    return rows


_CITY_POOL = [
    ("Chicago", "US"),
    ("Frankfurt", "DE"),
    ("Shanghai", "CN"),
    ("Rotterdam", "NL"),
    ("Dubai", "AE"),
    ("Singapore", "SG"),
    ("São Paulo", "BR"),
    ("Mumbai", "IN"),
    ("Tokyo", "JP"),
    ("Sydney", "AU"),
    ("Los Angeles", "US"),
    ("Hamburg", "DE"),
    ("Antwerp", "BE"),
    ("Busan", "KR"),
    ("Felixstowe", "GB"),
]

_INDUSTRIES = (
    "Retail / e-commerce",
    "Manufacturing",
    "Pharma",
    "Automotive",
    "Food & beverage",
    "Electronics",
    "Chemicals",
    "Machinery",
    "Textiles",
    "Energy",
)


def _all_demo_client_ids() -> list[str]:
    # Base ids — `_row` / `_remap_demo_refs` apply tenant prefix once.
    return [
        *SAMPLE_CLIENT_IDS_BASE,
        *[f"{BULK_CLI_PREFIX}{i:03d}" for i in range(1, BULK_COUNT + 1)],
    ]


def _bulk_clients() -> list[ClientRow]:
    rows: list[ClientRow] = []
    for i in range(1, BULK_COUNT + 1):
        cid = f"{BULK_CLI_PREFIX}{i:03d}"
        city, country = _CITY_POOL[(i * 3) % len(_CITY_POOL)]
        name = f"Bulk Demo Client {i:03d}"
        company = f"{name} — {city}"
        created = (date.today() - timedelta(days=i % 400)).isoformat()
        rows.append(
            ClientRow(
                id=cid,
                data={
                    "clientName": name,
                    "companyName": company,
                    "email": f"bulk-client-{i:03d}@demo-logistics.example",
                    "phone": f"+1-555-{(i % 800) + 100:03d}-{(i * 7919) % 10000:04d}",
                    "address": f"{100 + (i % 900)} Demo Street",
                    "city": city,
                    "state": "",
                    "country": country,
                    "industry": _INDUSTRIES[i % len(_INDUSTRIES)],
                    "contactPersonName": f"Contact {i}",
                    "contactPersonRole": "Logistics",
                    "contactPersonEmail": f"contact{i:03d}@demo-logistics.example",
                    "notes": f"Auto-generated bulk demo record #{i}.",
                    "status": "Inactive" if i % 7 == 0 else "Active",
                    "createdAt": created,
                    "logoUrl": dicebear_company_logo(company),
                    "logoAlt": f"{company} logo",
                },
            )
        )
    return rows


def _bulk_enquiries(alloc: CodeAllocator) -> list[EnquiryRow]:
    cids = _all_demo_client_ids()
    services = ("air", "sea", "road", "multimodal")
    statuses = ("New", "In Progress", "Quoted", "Closed")
    priorities = ("Low", "Normal", "High", "Critical")
    modes = ("Express", "FCL", "FTL", "LCL")
    rows: list[EnquiryRow] = []
    for i in range(1, BULK_COUNT + 1):
        cid = cids[(i - 1) % len(cids)]
        o_city, o_ct = _CITY_POOL[i % len(_CITY_POOL)]
        d_city, d_ct = _CITY_POOL[(i + 5) % len(_CITY_POOL)]
        if o_city == d_city:
            d_city, d_ct = _CITY_POOL[(i + 7) % len(_CITY_POOL)]
        svc = services[i % len(services)]
        budget = float(2000 + (i * 137) % 80000)
        created = (date.today() - timedelta(days=(i * 2) % 200)).isoformat()
        follow = (date.today() + timedelta(days=(i % 30) - 5)).isoformat()
        w_kg = float(100 + (i * 17) % 20000)
        vol = round(0.5 + (i % 50) * 0.8, 2)
        tags_pool = (
            [],
            ["Cargo Insurance"],
            ["Inland Transport Origin"],
            ["Customs Clearance (Dest.)", "Warehousing"],
        )
        extra_tags = tags_pool[i % len(tags_pool)]
        st = statuses[i % len(statuses)]
        sales_id, sales_name = _sales_user_for_index(i)
        currency = ("USD", "EUR", "USD")[i % 3]
        pricing_ids = _pricing_users_for_index(i, st)
        line_items = [
            {
                "id": f"li_bulk_{i}_1",
                "description": f"{svc.title()} primary — bulk #{i}",
                "quantity": 1,
                "assignedPricingUserIds": _line_pricing_assignees(0, pricing_ids),
            },
        ]
        if i % 3 == 0:
            line_items.append(
                {
                    "id": f"li_bulk_{i}_2",
                    "description": f"{svc.title()} ancillary — bulk #{i}",
                    "quantity": 1 + (i % 4),
                    "assignedPricingUserIds": _line_pricing_assignees(1, pricing_ids),
                }
            )
        pricing_by_user = _build_pricing_by_user(
            f"bulk_{i}", line_items, pricing_ids, currency, status=st, seed=i
        )
        rows.append(
            EnquiryRow(
                id=f"{BULK_ENQ_PREFIX}{i:03d}",
                data={
                    "enquiryId": alloc.allocate("enquiry"),
                    "inquiryDate": created,
                    "enquiryTemplate": ("sea_import", "air_export", "others", "sea_import")[i % 4],
                    "salesChannel": ("sales", "corporate", "")[i % 3],
                    "status": st,
                    "serviceType": svc,
                    "modeType": modes[i % len(modes)],
                    "shipmentType": ("export", "import", "domestic")[i % 3],
                    "incoterms": ("FOB", "CIF", "EXW", "DAP")[i % 4],
                    "priority": priorities[i % len(priorities)],
                    "originCity": o_city,
                    "originCountry": o_ct,
                    "originState": f"Region-{i % 12}" if o_ct in ("US", "DE", "CN") else "",
                    "originPortCode": f"P{i % 9000:04d}",
                    "destCity": d_city,
                    "destCountry": d_ct,
                    "destState": f"Area-{(i + 3) % 15}" if d_ct in ("US", "DE", "NL") else "",
                    "destPortCode": f"D{(i * 7) % 9000:04d}",
                    "pickupType": "door" if i % 2 == 0 else "port",
                    "deliveryType": "port" if i % 3 == 0 else "door",
                    "pickupAddress": f"{100 + i} Demo Pickup St, {o_city}",
                    "deliveryAddress": f"{200 + i} Demo Delivery Ave, {d_city}",
                    "commodityDescription": f"General cargo — bulk seed {i} ({svc})",
                    "description": f"{svc} move #{i}",
                    "hsCode": f"8471.{(i % 89) + 10}",
                    "cargoCategory": ("general", "fragile", "perishable", "dangerous")[i % 4],
                    "packagingType": ("cartons", "pallets", "drums", "loose")[i % 4],
                    "numPackages": 1 + (i % 120),
                    "dimLengthCm": 80 + (i % 200),
                    "dimWidthCm": 60 + (i % 150),
                    "dimHeightCm": 70 + (i % 180),
                    "dimensionsDescription": f"Bulk demo dims vary — row {i}",
                    "grossWeightKg": w_kg,
                    "netWeightKg": round(w_kg * 0.92, 2),
                    "volumeCbm": vol,
                    "grossWeightTons": round(w_kg / 1000, 3),
                    "cargoReadiness": (date.today() + timedelta(days=(i % 20))).isoformat(),
                    "enquiryRemarks": f"Auto bulk remark #{i}: please quote all-in.",
                    "requiredSchedule": "Standard demo SLA — no live booking",
                    "dangerousGoods": "yes" if i % 17 == 0 else "no",
                    "unNumber": "UN1263" if i % 17 == 0 else "",
                    "imoClass": "3" if i % 17 == 0 else "",
                    "tempControlRequired": "yes" if i % 11 == 0 else "no",
                    "tempRange": "+2°C to +8°C" if i % 11 == 0 else "",
                    "insuranceRequired": "yes" if i % 9 == 0 else "no",
                    "customsClearanceOrigin": "yes" if i % 13 == 0 else "no",
                    "customsClearanceDestination": "yes" if i % 10 == 0 else "no",
                    "specialHandling": "Demo only — stack height 1.6m max" if i % 7 == 0 else "",
                    "airChargeableWeightKg": round(w_kg * 1.15, 1) if svc == "air" else "",
                    "airIataCode": "DEMO" if svc == "air" else "",
                    "airPreferredAirline": "Any IATA carrier" if svc == "air" else "",
                    "airTransitTimeReq": "72h" if svc == "air" else "",
                    "airAwbType": "house",
                    "seaContainerType": ("40HC", "20GP", "40GP")[i % 3] if svc in ("sea", "multimodal") else "40HC",
                    "seaContainerCount": (i % 3) if svc in ("sea", "multimodal") else 0,
                    "seaLoadType": ("FCL", "LCL")[i % 2] if svc in ("sea", "multimodal") else "FCL",
                    "seaShippingLinePreference": "No preference (demo)",
                    "seaFreeDaysRequired": "14" if svc in ("sea", "multimodal") else "",
                    "seaPortCutoffDate": (date.today() + timedelta(days=(i % 14) + 3)).isoformat()
                    if svc in ("sea", "multimodal")
                    else "",
                    "roadVehicleType": "Standard truck" if svc == "road" else "",
                    "roadLoadType": ("full", "partial")[i % 2] if svc == "road" else "full",
                    "roadRoutePreference": f"Highway corridor {i % 5}" if svc == "road" else "",
                    "roadTransitDays": 1 + (i % 5) if svc == "road" else "",
                    "roadTollPermitNotes": "EU vignette OK" if svc == "road" and d_ct == "DE" else "",
                    "targetBudget": budget,
                    "expectedValue": budget,
                    "currency": currency,
                    "assignedSalesUserId": sales_id,
                    "salesPersonAssigned": sales_name,
                    "paymentTerms": ("Net 30", "Net 14", "Prepaid")[i % 3],
                    "paymentCollectMode": ("prepaid", "collect")[i % 2],
                    "attachHasInvoice": i % 4 == 0,
                    "attachHasPackingList": i % 3 != 0,
                    "attachHasMsds": i % 17 == 0,
                    "attachOtherNotes": f"Bulk row {i} attachments placeholder",
                    "readyDate": (date.today() + timedelta(days=(i % 45))).isoformat(),
                    "pickupDate": (date.today() + timedelta(days=(i % 30))).isoformat(),
                    "expectedDeliveryDate": (date.today() + timedelta(days=40 + (i % 20))).isoformat(),
                    "deadlineSla": (date.today() + timedelta(days=(i % 10))).isoformat(),
                    "followUpDate": follow,
                    "enquiryReceivedAt": f"{created}T{(8 + (i % 8)):02d}:00",
                    "quoteSentAt": f"{created}T{(14 + (i % 6)):02d}:00" if i % 2 == 0 else "",
                    "branchLocation": f"Demo branch {(i % 6) + 1}",
                    "internalNotes": f"Bulk autogen #{i} — not a real move",
                    "source": ("website", "call", "email", "referral")[i % 4],
                    "clientId": cid,
                    "customerCompanyName": f"Bulk Demo Co {i:04d}",
                    "contactPerson": f"Shipper {i}",
                    "contactEmail": f"shipper{i:03d}@example.com",
                    "contactPhone": f"+1-555-01{(i % 90):02d}",
                    "gstTaxId": f"DEMO-TAX-{i:05d}",
                    "customerType": ("shipper", "consignee", "agent")[i % 3],
                    "lineItems": line_items,
                    "assignedPricingUserIds": pricing_ids,
                    "pricingByUser": pricing_by_user,
                    "cargoLines": [
                        {
                            "id": f"cargo_bulk_{i}_a",
                            "description": f"Primary lot — {o_city} to {d_city}",
                            "packagingType": "pallets",
                            "quantity": 1 + (i % 8),
                            "grossWeightKg": round(w_kg * 0.55, 2),
                            "volumeCbm": round(vol * 0.5, 2),
                            "dimensionsCm": f"{100 + (i % 40)}×80×{(i % 60) + 100}",
                        },
                        {
                            "id": f"cargo_bulk_{i}_b",
                            "description": f"Secondary lot — overflow cartons #{i}",
                            "packagingType": "cartons",
                            "quantity": 4 + (i % 20),
                            "grossWeightKg": round(w_kg * 0.45, 2),
                            "volumeCbm": round(vol * 0.5, 2),
                            "dimensionsCm": "60×40×40",
                        },
                    ],
                    "additionalServiceTags": extra_tags,
                    "routePolText": f"{o_city} ({o_ct})",
                    "routePodText": f"{d_city} ({d_ct})",
                    "enquiryValidUntil": (date.today() + timedelta(days=25 + (i % 20))).isoformat(),
                    "declaredValueUsd": round(budget * 1.25, 2),
                    "createdAt": created,
                },
            )
        )
    return rows


def _bulk_quotations(alloc: CodeAllocator) -> list[QuotationRow]:
    cids = _all_demo_client_ids()
    statuses = ("Draft", "Sent", "Accepted", "Rejected")
    rows: list[QuotationRow] = []
    for i in range(1, BULK_COUNT + 1):
        cid = cids[(i - 1) % len(cids)]
        eid = f"{BULK_ENQ_PREFIX}{i:03d}"
        st = statuses[i % len(statuses)]
        currency = ("USD", "EUR", "GBP")[i % 3]
        n_items = 1 + (i % 3)
        items: list[dict] = []
        subtotal = 0.0
        tax_total = 0.0
        for j in range(n_items):
            qty = 1 + (j + i) % 4
            price = float(500 + ((i + j) * 211) % 12000)
            tax_pct = (0, 0, 10, 19, 21)[(i + j) % 5]
            line_base = qty * price
            line_tax = line_base * (tax_pct / 100.0)
            subtotal += line_base
            tax_total += line_tax
            items.append(
                {
                    "name": f"Bulk line {j + 1} — quote {i}",
                    "quantity": qty,
                    "price": price,
                    "taxPercent": tax_pct,
                }
            )
        discount = float((i * 17) % 500) if st == "Sent" else 0.0
        total = subtotal + tax_total
        final_amt = max(0.0, total - discount)
        created = (date.today() - timedelta(days=(i * 3) % 180)).isoformat()
        data: dict = {
            "quoteId": alloc.allocate("quotation"),
            "clientId": cid,
            "enquiryId": eid,
            "status": st,
            "currency": currency,
            "discount": discount,
            "items": items,
            "subtotal": round(subtotal, 2),
            "taxTotal": round(tax_total, 2),
            "total": round(total, 2),
            "finalAmount": round(final_amt, 2),
            "createdAt": created,
        }
        if st == "Sent":
            data["clientResponseToken"] = f"bulk-token-{i:04d}"
        if st == "Accepted":
            data["clientResponseToken"] = f"bulk-used-{i:04d}"
            data["clientRespondedAt"] = YESTERDAY + "T10:00:00Z"
            data["clientResponseAction"] = "Accepted"
        if st == "Rejected":
            data["clientResponseToken"] = f"bulk-rej-{i:04d}"
            data["clientRespondedAt"] = LAST_WEEK + "T15:00:00Z"
            data["clientResponseAction"] = "Rejected"
        rows.append(QuotationRow(id=f"{BULK_Q_PREFIX}{i:03d}", data=data))
    return rows


def _bulk_invoices(bulk_q_rows: list[QuotationRow], alloc: CodeAllocator) -> list[InvoiceRow]:
    cids = _all_demo_client_ids()
    rows: list[InvoiceRow] = []
    for i in range(1, BULK_COUNT + 1):
        cid = cids[(i - 1) % len(cids)]
        q_display = bulk_q_rows[i - 1].data["quoteId"]
        total = float(800 + (i * 293) % 95000)
        pay_roll = ("Paid", "Pending", "Overdue", "Pending")
        pay = pay_roll[i % len(pay_roll)]
        if pay == "Paid":
            paid, due_amt = total, 0.0
        elif pay == "Overdue":
            paid, due_amt = 0.0, total
        else:
            paid = round(total * ((i % 5) * 0.15), 2)
            due_amt = round(max(0.0, total - paid), 2)
        due_day = date.today() + timedelta(days=(i % 60) - 30)
        rows.append(
            InvoiceRow(
                id=f"{BULK_INV_PREFIX}{i:03d}",
                data={
                    "invoiceId": alloc.allocate("invoice"),
                    "clientId": cid,
                    "quoteId": q_display,
                    "billingAddress": f"Bulk billing address {i}, Demo City",
                    "currency": ("USD", "EUR")[i % 2],
                    "items": [
                        {
                            "name": f"Bulk invoice charges #{i}",
                            "quantity": 1,
                            "price": total,
                            "taxPercent": 0,
                        }
                    ],
                    "totalAmount": round(total, 2),
                    "paidAmount": paid,
                    "dueAmount": due_amt,
                    "paymentStatus": pay,
                    "paymentMethod": ("Bank transfer", "SEPA", "Wire")[i % 3],
                    "dueDate": due_day.isoformat(),
                    "createdAt": (date.today() - timedelta(days=(i * 2) % 120)).isoformat(),
                },
            )
        )
    return rows


def _templates():
    return [
        EmailTemplateRow(
            id="sample_tpl_client_note",
            data={
                "category": "client_email",
                "name": "Sample — Client update",
                "subjectTemplate": "Update for {{clientCompanyName}}",
                "bodyHtmlTemplate": "<p>Hello {{recipientName}},</p><p>{{body}}</p><p>— {{senderName}}</p>",
                "isDefault": False,
                "branding": {
                    "companyName": "Demo Logistics Co",
                    "accentColor": "#2563eb",
                    "logoUrl": dicebear_company_logo("Demo Logistics Co"),
                    "logoAlt": "Demo Logistics Co logo",
                    "logoMaxWidthPx": 160,
                    "headerTagline": "We move what matters",
                    "footerNote": "This is sample data from the demo seed.",
                },
            },
        ),
        EmailTemplateRow(
            id="sample_tpl_quote_client",
            data={
                "category": "quotation",
                "name": "Sample — Client quotation",
                "subjectTemplate": "Quotation {{quoteId}} — {{clientCompanyName}}",
                "bodyHtmlTemplate": "<p>Dear {{clientContactName}},</p>{{clientDetailsBlock}}{{quotationLineItemsBlock}}{{quotationTotalsBlock}}{{quotationClientActions}}",
                "isDefault": False,
                "branding": {
                    "companyName": "Demo Logistics Co",
                    "accentColor": "#059669",
                    "logoUrl": dicebear_company_logo("Demo Logistics quotations"),
                    "logoAlt": "Demo Logistics Co logo",
                    "logoMaxWidthPx": 160,
                    "headerTagline": "",
                    "footerNote": "",
                },
            },
        ),
    ]


def _settings_brevo_ui():
    return [
        AppSettingsRow(
            key="brevo",
            data={
                "senderEmail": "noreply@demo-logistics.local",
                "senderName": "Demo Logistics",
                "replyToEmail": "support@demo-logistics.local",
                "organizationName": "Demo Logistics Co",
                "apiKey": "",
            },
        ),
        AppSettingsRow(
            key="ui",
            data={"sidebarCollapsed": False, "dashboardShowKpis": True},
        ),
    ]


def _brevo_settings_configured(row: BrevoSettings | None) -> bool:
    if not row:
        return False
    if (row.api_key or "").strip():
        return True
    sender = (row.sender_email or "").strip()
    return bool(sender and sender != "noreply@demo-logistics.local")


def _apply_demo_brevo_settings(db: Session, data: dict[str, Any]) -> None:
    """Seed demo Brevo defaults only when an operator has not configured Brevo yet."""
    tid = _seed_tid()
    row = db.get(BrevoSettings, tid)
    if _brevo_settings_configured(row):
        return
    if not row:
        row = BrevoSettings(tenant_id=tid)
        db.add(row)
    b = strip_to_model(data, BrevoSettingsWrite)
    row.sender_email = b.sender_email
    row.sender_name = b.sender_name
    row.reply_to_email = b.reply_to_email
    row.organization_name = b.organization_name
    row.api_key = b.api_key


def _apply_demo_ui_settings(db: Session, data: dict[str, Any]) -> None:
    tid = _seed_tid()
    row = db.get(UiSettings, tid)
    if not row:
        row = UiSettings(tenant_id=tid)
        db.add(row)
    u = strip_to_model(data, UiSettingsWrite)
    if u.sidebar_collapsed is not None:
        row.sidebar_collapsed = u.sidebar_collapsed
    if u.dashboard_show_kpis is not None:
        row.dashboard_show_kpis = u.dashboard_show_kpis

