"""
Curated CRM rows for management report demos (``rpt_*`` ids).

Small volume (~6 clients, ~20 enquiries, ~10 quotations, ~10 invoices) but covers:
- All 8 report tabs (overview, sales, pipeline, financial, clients, operations, pricing, conversion)
- Date presets (this month, last month, YTD, last 12 months, all time)
- Sales-team filter for every demo sales/admin/boss user
- Enquiry dimensions (status, service, template, shipment, channel, customer type, lanes)
- Quote outcomes (Draft / Sent / Accepted / Rejected)
- AR buckets (current, 1–30, 31–60, 61–90, 90+ past due) and payment methods

Run: ``python backend/scripts/seed_report_demo_data.py`` (see script for flags).
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlalchemy import delete, or_, select, text
from sqlalchemy.orm import Session

from app.business_code import CodeAllocator
from app.demo_seed import _enrich_enquiry_demo_payload
from app.crud import client as client_crud
from app.crud import enquiry as enquiry_crud
from app.crud import invoice as invoice_crud
from app.crud import quotation as quotation_crud
from app.demo_users import (
    DEMO_STAFF_BY_ID,
    commit_demo_staff_users,
    demo_pricing_user_ids,
    demo_staff_ids_for_role,
)

# Explicit ids — do not rely on list order for per-user report demos.
U_SALES = "u_sales"
U_SALES_APAC = "u_sales_apac"  # Mei Chen (Sales APAC)
U_SALES_EMEA = "u_sales_emea"
U_SALES_AMER = "u_sales_amer"
U_ADMIN = "u_admin"
U_ADMIN_OPS = "u_admin_ops"
U_BOSS = "u_boss"
U_BOSS_REGIONAL = "u_boss_regional"
from app.models import Client, Enquiry, Invoice, Quotation
from app.schemas.client import ClientWrite
from app.schemas.enquiry import EnquiryWrite
from app.schemas.invoice import InvoiceWrite
from app.schemas.quotation import QuotationWrite
from app.seed_marshal import strip_to_model

RPT_VERSION = "v2"
RPT_CLIENT_PREFIX = "rpt_cli_"
RPT_ENQ_PREFIX = "rpt_enq_"
RPT_Q_PREFIX = "rpt_q_"
RPT_INV_PREFIX = "rpt_inv_"

MARKER_CLIENT = f"{RPT_CLIENT_PREFIX}01"


@dataclass(frozen=True, slots=True)
class _ClientSpec:
    id: str
    name: str
    company: str
    email: str
    city: str
    country: str
    created_days_ago: int


@dataclass(frozen=True, slots=True)
class _EnquirySpec:
    id: str
    client_id: str
    sales_user_id: str
    pricing_user_ids: tuple[str, ...]
    created_days_ago: int
    status: str
    service_type: str
    mode_type: str
    shipment_type: str
    enquiry_template: str
    sales_channel: str
    customer_type: str
    origin_country: str
    origin_city: str
    dest_country: str
    dest_city: str
    target_budget: float
    currency: str
    commodity: str


@dataclass(frozen=True, slots=True)
class _QuoteSpec:
    id: str
    enquiry_id: str
    client_id: str
    status: str
    created_days_ago: int
    amount: float
    currency: str


@dataclass(frozen=True, slots=True)
class _InvoiceSpec:
    id: str
    quote_id: str
    client_id: str
    created_days_ago: int
    payment_status: str
    payment_method: str
    total: float
    paid: float
    due_days_from_today: int


def _utc_days_ago(days: int, hour: int = 10) -> datetime:
    base = datetime.now(timezone.utc).replace(hour=hour, minute=0, second=0, microsecond=0)
    return base - timedelta(days=days)


def _patch_created_at(db: Session, table: str, row_id: str, created_at: datetime) -> None:
    db.execute(
        text(f"UPDATE {table} SET created_at = :ts, updated_at = :ts WHERE id = :id"),
        {"ts": created_at, "id": row_id},
    )


def _patch_invoice_due(db: Session, inv_id: str, due_date: date) -> None:
    db.execute(
        text("UPDATE invoices SET due_date = :due WHERE id = :id"),
        {"due": due_date, "id": inv_id},
    )


def _invalidate_report_caches() -> None:
    from app.crud.list_query import invalidate_list_cache
    from app.redis_cache import cache_delete, cache_invalidate_prefix
    from app.services.app_shell_cache import invalidate_app_shell_cache

    for count_key, prefix in (
        ("crm:clients:count", "crm:clients:page:"),
        ("crm:enquiries:count", "crm:enquiries:page:"),
        ("crm:quotations:count", "crm:quotations:page:"),
        ("crm:invoices:count", "crm:invoices:page:"),
    ):
        invalidate_list_cache(count_key, prefix)
    cache_delete("crm:email-templates:list")
    invalidate_app_shell_cache()
    cache_invalidate_prefix("crm:reports:")
    try:
        from app.database import migration_engine
        from app.services.report_views import refresh_report_materialized_views

        refresh_report_materialized_views(migration_engine, concurrent=False)
    except Exception:
        pass


def _delete_report_rows(db: Session) -> None:
    db.execute(delete(Invoice).where(Invoice.id.like(f"{RPT_INV_PREFIX}%")))
    db.execute(delete(Quotation).where(Quotation.id.like(f"{RPT_Q_PREFIX}%")))
    db.execute(delete(Enquiry).where(Enquiry.id.like(f"{RPT_ENQ_PREFIX}%")))
    db.execute(delete(Client).where(Client.id.like(f"{RPT_CLIENT_PREFIX}%")))


def report_demo_status(db: Session) -> dict[str, Any]:
    installed = db.get(Client, MARKER_CLIENT) is not None
    return {"installed": installed, "version": RPT_VERSION if installed else None}


def _clients() -> list[_ClientSpec]:
    return [
        _ClientSpec(f"{RPT_CLIENT_PREFIX}01", "Report Demo — Acme", "Acme Report Co", "rpt-acme@demo.example", "Chicago", "US", 400),
        _ClientSpec(f"{RPT_CLIENT_PREFIX}02", "Report Demo — Globex", "Globex Report BV", "rpt-globex@demo.example", "Rotterdam", "NL", 320),
        _ClientSpec(f"{RPT_CLIENT_PREFIX}03", "Report Demo — Initech", "Initech Report GmbH", "rpt-initech@demo.example", "Munich", "DE", 180),
        _ClientSpec(f"{RPT_CLIENT_PREFIX}04", "Report Demo — Wayne", "Wayne Report Inc", "rpt-wayne@demo.example", "New York", "US", 90),
        _ClientSpec(f"{RPT_CLIENT_PREFIX}05", "Report Demo — Pacific", "Pacific Trade Pte", "rpt-pacific@demo.example", "Singapore", "SG", 45),
        _ClientSpec(f"{RPT_CLIENT_PREFIX}06", "Report Demo — Euro", "Euro Freight SAS", "rpt-euro@demo.example", "Paris", "FR", 15),
    ]


def _enquiries() -> list[_EnquirySpec]:
    pricing = list(demo_pricing_user_ids()) or ["u_pricing1"]
    rows: list[_EnquirySpec] = []

    def add(
        suffix: str,
        client_idx: int,
        sales_uid: str,
        *,
        days: int,
        status: str,
        service: str,
        mode: str,
        ship: str,
        template: str,
        channel: str,
        ctype: str,
        oc: str,
        ocity: str,
        dc: str,
        dcity: str,
        budget: float,
        currency: str = "USD",
        commodity: str = "General cargo",
        pricing_idx: int = 0,
        extra_pricing: bool = False,
    ) -> None:
        pids = [pricing[pricing_idx % len(pricing)]]
        if extra_pricing and len(pricing) > 1:
            pids.append(pricing[(pricing_idx + 1) % len(pricing)])
        rows.append(
            _EnquirySpec(
                id=f"{RPT_ENQ_PREFIX}{suffix}",
                client_id=f"{RPT_CLIENT_PREFIX}{client_idx:02d}",
                sales_user_id=sales_uid,
                pricing_user_ids=tuple(dict.fromkeys(pids)),
                created_days_ago=days,
                status=status,
                service_type=service,
                mode_type=mode,
                shipment_type=ship,
                enquiry_template=template,
                sales_channel=channel,
                customer_type=ctype,
                origin_country=oc,
                origin_city=ocity,
                dest_country=dc,
                dest_city=dcity,
                target_budget=budget,
                currency=currency,
                commodity=commodity,
            )
        )

    sales = list(demo_staff_ids_for_role("sales")) or ["u_sales"]
    admins = list(demo_staff_ids_for_role("admin")) or ["u_admin"]
    bosses = list(demo_staff_ids_for_role("boss")) or ["u_boss"]

    # Per demo sales / admin / boss user — at least one visible pipeline row each (YTD-friendly dates).
    add("sales_main", 1, U_SALES, days=3, status="New", service="air", mode="Express", ship="export",
        template="air_export", channel="sales", ctype="shipper", oc="US", ocity="Chicago", dc="DE", dcity="Frankfurt", budget=8500)
    add("sales_apac", 5, U_SALES_APAC, days=12, status="In Progress", service="sea", mode="FCL", ship="export",
        template="sea_import", channel="corporate", ctype="consignee", oc="CN", ocity="Shanghai", dc="SG", dcity="Singapore", budget=22000, pricing_idx=1)
    add("sales_emea", 6, U_SALES_EMEA, days=28, status="Quoted", service="road", mode="FTL", ship="domestic",
        template="others", channel="sales", ctype="agent", oc="FR", ocity="Paris", dc="DE", dcity="Berlin", budget=4100, currency="EUR")
    add("sales_amer", 4, U_SALES_AMER, days=8, status="Quoted", service="air", mode="Standard", ship="import",
        template="air_export", channel="corporate", ctype="consignee", oc="BR", ocity="São Paulo", dc="US", dcity="Miami", budget=12500)
    add("admin_ops", 3, U_ADMIN_OPS, days=18, status="In Progress", service="multimodal", mode="LCL", ship="import",
        template="sea_import", channel="sales", ctype="shipper", oc="IN", ocity="Mumbai", dc="NL", dcity="Rotterdam", budget=9800, extra_pricing=True)
    add("admin_pipe", 2, U_ADMIN, days=35, status="Quoted", service="sea", mode="FCL", ship="export",
        template="sea_import", channel="corporate", ctype="shipper", oc="NL", ocity="Rotterdam", dc="US", dcity="Houston", budget=31000, currency="EUR", pricing_idx=2)
    add("boss_mgmt", 2, U_BOSS, days=55, status="In Progress", service="air", mode="Charter", ship="export",
        template="air_export", channel="sales", ctype="shipper", oc="GB", ocity="London", dc="AE", dcity="Dubai", budget=45000)
    add("boss_reg", 6, U_BOSS_REGIONAL, days=22, status="New", service="road", mode="LTL", ship="domestic",
        template="others", channel="", ctype="agent", oc="DE", ocity="Hamburg", dc="PL", dcity="Warsaw", budget=2900, currency="EUR")

    # Extra Mei Chen (APAC) pipeline — obvious when filtering Sales rep focus to her name.
    add("meichen_focus", 5, U_SALES_APAC, days=6, status="Quoted", service="air", mode="Express", ship="export",
        template="air_export", channel="sales", ctype="shipper", oc="CN", ocity="Shenzhen", dc="US", dcity="Los Angeles",
        budget=16800, commodity="Electronics — APAC export (Mei Chen demo)")

    # Status / funnel coverage
    add("closed_lost", 3, sales[0], days=200, status="Closed", service="sea", mode="LCL", ship="import",
        template="sea_import", channel="sales", ctype="shipper", oc="JP", ocity="Tokyo", dc="US", dcity="Los Angeles", budget=0)
    add("new_rush", 1, sales[0], days=1, status="New", service="air", mode="Express", ship="export",
        template="air_export", channel="sales", ctype="shipper", oc="US", ocity="Dallas", dc="MX", dcity="Monterrey", budget=6200)

    # Month spread for trend charts (last 12 months)
    add("trend_m11", 1, sales[0], days=330, status="Quoted", service="sea", mode="FCL", ship="export",
        template="sea_import", channel="corporate", ctype="shipper", oc="US", ocity="Savannah", dc="GB", dcity="Felixstowe", budget=18000)
    add("trend_m8", 2, sales[1] if len(sales) > 1 else sales[0], days=240, status="In Progress", service="air", mode="Standard", ship="import",
        template="air_export", channel="sales", ctype="consignee", oc="KR", ocity="Busan", dc="AU", dcity="Sydney", budget=11000)
    add("trend_m5", 4, sales[2] if len(sales) > 2 else sales[0], days=150, status="Quoted", service="road", mode="FTL", ship="domestic",
        template="others", channel="sales", ctype="shipper", oc="US", ocity="Atlanta", dc="US", dcity="Charlotte", budget=1800)
    add("trend_m2", 5, sales[3] if len(sales) > 3 else sales[0], days=65, status="Closed", service="sea", mode="LCL", ship="export",
        template="sea_import", channel="corporate", ctype="agent", oc="VN", ocity="Ho Chi Minh City", dc="US", dcity="Long Beach", budget=5400)
    add("trend_last_m", 6, bosses[0], days=38, status="Quoted", service="multimodal", mode="LCL", ship="import",
        template="others", channel="sales", ctype="consignee", oc="IT", ocity="Milan", dc="CH", dcity="Zurich", budget=7200, currency="EUR")

    # Pricing workload — one row per pricing demo user (assigned to that pricing user)
    for i, pid in enumerate(pricing[:5]):
        rows.append(
            _EnquirySpec(
                id=f"{RPT_ENQ_PREFIX}pricing_{i + 1}",
                client_id=f"{RPT_CLIENT_PREFIX}{(i % 6) + 1:02d}",
                sales_user_id=sales[i % len(sales)],
                pricing_user_ids=(pid,),
                created_days_ago=10 + i * 4,
                status="In Progress" if i % 2 else "Quoted",
                service_type=("air", "sea", "road", "sea", "multimodal")[i % 5],
                mode_type=("Express", "LCL", "FTL", "FCL", "LCL")[i % 5],
                shipment_type=("export", "import", "domestic", "export", "import")[i % 5],
                enquiry_template=("air_export", "sea_import", "others", "sea_import", "others")[i % 5],
                sales_channel="sales",
                customer_type="shipper",
                origin_country=("US", "CN", "DE", "SG", "IN")[i % 5],
                origin_city=("Seattle", "Ningbo", "Frankfurt", "Singapore", "Chennai")[i % 5],
                dest_country=("JP", "US", "FR", "AU", "AE")[i % 5],
                dest_city=("Osaka", "Seattle", "Lyon", "Melbourne", "Dubai")[i % 5],
                target_budget=5000 + i * 900,
                currency="USD",
                commodity=f"Pricing queue demo — {pid}",
            )
        )

    return rows


def _quotations() -> list[_QuoteSpec]:
    return [
        _QuoteSpec(f"{RPT_Q_PREFIX}draft", "rpt_enq_sales_main", "rpt_cli_01", "Draft", 2, 7800, "USD"),
        _QuoteSpec(f"{RPT_Q_PREFIX}sent", "rpt_enq_sales_emea", "rpt_cli_06", "Sent", 25, 4200, "EUR"),
        _QuoteSpec(f"{RPT_Q_PREFIX}meichen_sent", "rpt_enq_meichen_focus", "rpt_cli_05", "Sent", 5, 16200, "USD"),
        _QuoteSpec(f"{RPT_Q_PREFIX}accepted_sea", "rpt_enq_sales_apac", "rpt_cli_05", "Accepted", 10, 21500, "USD"),
        _QuoteSpec(f"{RPT_Q_PREFIX}rejected", "rpt_enq_closed_lost", "rpt_cli_03", "Rejected", 195, 8900, "USD"),
        _QuoteSpec(f"{RPT_Q_PREFIX}sent_amer", "rpt_enq_sales_amer", "rpt_cli_04", "Sent", 7, 11800, "USD"),
        _QuoteSpec(f"{RPT_Q_PREFIX}accepted_boss", "rpt_enq_boss_mgmt", "rpt_cli_02", "Accepted", 50, 44000, "USD"),
        _QuoteSpec(f"{RPT_Q_PREFIX}draft_admin", "rpt_enq_admin_ops", "rpt_cli_03", "Draft", 16, 9500, "USD"),
        _QuoteSpec(f"{RPT_Q_PREFIX}accepted_trend", "rpt_enq_trend_m11", "rpt_cli_01", "Accepted", 325, 17500, "USD"),
        _QuoteSpec(f"{RPT_Q_PREFIX}sent_trend", "rpt_enq_trend_m8", "rpt_cli_02", "Sent", 235, 10500, "USD"),
        _QuoteSpec(f"{RPT_Q_PREFIX}accepted_admin", "rpt_enq_admin_pipe", "rpt_cli_02", "Accepted", 32, 30500, "EUR"),
    ]


def _invoices() -> list[_InvoiceSpec]:
    return [
        _InvoiceSpec(f"{RPT_INV_PREFIX}meichen_paid", f"{RPT_Q_PREFIX}accepted_sea", "rpt_cli_05", 7, "Paid", "Wire", 21500, 21500, -3),
        _InvoiceSpec(f"{RPT_INV_PREFIX}paid2", f"{RPT_Q_PREFIX}accepted_boss", "rpt_cli_02", 45, "Paid", "Wire", 44000, 44000, -10),
        _InvoiceSpec(f"{RPT_INV_PREFIX}paid3", f"{RPT_Q_PREFIX}accepted_trend", "rpt_cli_01", 320, "Paid", "Bank transfer", 17500, 17500, -20),
        _InvoiceSpec(f"{RPT_INV_PREFIX}current", f"{RPT_Q_PREFIX}sent_amer", "rpt_cli_04", 6, "Pending", "Bank transfer", 11800, 0, 14),
        _InvoiceSpec(f"{RPT_INV_PREFIX}partial", f"{RPT_Q_PREFIX}accepted_admin", "rpt_cli_02", 30, "Pending", "Wire", 30500, 12000, 21),
        _InvoiceSpec(f"{RPT_INV_PREFIX}od_30", f"{RPT_Q_PREFIX}sent", "rpt_cli_06", 24, "Overdue", "Bank transfer", 4200, 0, -18),
        _InvoiceSpec(f"{RPT_INV_PREFIX}od_60", f"{RPT_Q_PREFIX}sent_trend", "rpt_cli_02", 230, "Overdue", "SEPA", 10500, 0, -48),
        _InvoiceSpec(f"{RPT_INV_PREFIX}od_90", f"{RPT_Q_PREFIX}rejected", "rpt_cli_03", 190, "Overdue", "Bank transfer", 8900, 0, -78),
        _InvoiceSpec(f"{RPT_INV_PREFIX}od_120", "", "rpt_cli_03", 185, "Overdue", "Wire", 2500, 0, -115),
    ]


def _build_enquiry_payload(spec: _EnquirySpec, alloc: CodeAllocator) -> dict[str, Any]:
    sales_name = DEMO_STAFF_BY_ID.get(spec.sales_user_id, {}).get("name", "Sales")
    line_id = f"li_{spec.id}"
    line_items = [
        {
            "id": line_id,
            "description": spec.commodity,
            "quantity": 1,
            "assignedPricingUserIds": list(spec.pricing_user_ids),
        }
    ]
    pricing_by_user: dict[str, Any] = {}
    for uid in spec.pricing_user_ids:
        pricing_by_user[uid] = {
            line_id: [
                {
                    "id": f"pq_{spec.id}_{uid}",
                    "label": f"Option — {spec.origin_city}→{spec.dest_city}",
                    "amount": spec.target_budget,
                    "currency": spec.currency,
                }
            ]
        }
    payload = {
        "id": spec.id,
        "enquiryId": alloc.allocate("enquiry"),
        "inquiryDate": (date.today() - timedelta(days=spec.created_days_ago)).isoformat(),
        "status": spec.status,
        "serviceType": spec.service_type,
        "modeType": spec.mode_type,
        "shipmentType": spec.shipment_type,
        "enquiryTemplate": spec.enquiry_template,
        "salesChannel": spec.sales_channel,
        "customerType": spec.customer_type,
        "originCountry": spec.origin_country,
        "originCity": spec.origin_city,
        "destCountry": spec.dest_country,
        "destCity": spec.dest_city,
        "commodityDescription": spec.commodity,
        "targetBudget": spec.target_budget,
        "currency": spec.currency,
        "clientId": spec.client_id,
        "customerCompanyName": spec.client_id,
        "contactPerson": "Report demo contact",
        "contactEmail": "reports@demo-logistics.example",
        "assignedSalesUserId": spec.sales_user_id,
        "salesPersonAssigned": sales_name,
        "lineItems": line_items,
        "assignedPricingUserIds": list(spec.pricing_user_ids),
        "pricingByUser": pricing_by_user,
        "internalNotes": "Report demo seed — safe to delete with seed_report_demo_data.py --remove",
    }
    return _enrich_enquiry_demo_payload(payload)


def _build_quote_payload(spec: _QuoteSpec, alloc: CodeAllocator) -> dict[str, Any]:
    return {
        "id": spec.id,
        "quoteId": alloc.allocate("quotation"),
        "clientId": spec.client_id,
        "enquiryId": spec.enquiry_id,
        "status": spec.status,
        "currency": spec.currency,
        "discount": 0,
        "items": [{"name": "Freight charges", "quantity": 1, "price": spec.amount, "taxPercent": 0}],
        "subtotal": spec.amount,
        "taxTotal": 0,
        "total": spec.amount,
        "finalAmount": spec.amount,
        "clientResponseToken": f"rpt-token-{spec.id}",
    }


def _build_invoice_payload(spec: _InvoiceSpec, alloc: CodeAllocator) -> dict[str, Any]:
    due_amt = round(max(0.0, spec.total - spec.paid), 2)
    return {
        "id": spec.id,
        "invoiceId": alloc.allocate("invoice"),
        "clientId": spec.client_id,
        "quoteId": spec.quote_id or None,
        "billingAddress": "Report demo billing address",
        "currency": "USD",
        "items": [{"name": "Freight invoice", "quantity": 1, "price": spec.total, "taxPercent": 0}],
        "totalAmount": spec.total,
        "paidAmount": spec.paid,
        "dueAmount": due_amt,
        "paymentStatus": spec.payment_status,
        "paymentMethod": spec.payment_method,
        "dueDate": (date.today() + timedelta(days=spec.due_days_from_today)).isoformat(),
    }


def seed_report_demo_data(db: Session, *, replace: bool = False) -> dict[str, Any]:
    """
    Insert curated ``rpt_*`` rows for report walkthroughs.

    Does not remove or replace the main ``sample_*`` / ``bulk_*`` demo seed.
    """
    if report_demo_status(db)["installed"] and not replace:
        return {
            "ok": False,
            "detail": (
                "Report demo data already installed. "
                "Use --force to replace or --remove to clear rpt_* rows."
            ),
        }

    staff_created = commit_demo_staff_users(db)
    if replace:
        _delete_report_rows(db)
        db.commit()

    alloc = CodeAllocator.from_settings(None, None)
    client_specs = _clients()
    enquiry_specs = _enquiries()
    quote_specs = _quotations()
    invoice_specs = _invoices()

    for cs in client_specs:
        if db.get(Client, cs.id):
            continue
        client_crud.create_client(
            db,
            strip_to_model(
                {
                    "id": cs.id,
                    "clientName": cs.name,
                    "companyName": cs.company,
                    "email": cs.email,
                    "phone": "+1-555-0199",
                    "city": cs.city,
                    "country": cs.country,
                    "contactPersonName": "Report Demo",
                    "contactPersonEmail": cs.email,
                    "status": "Active",
                },
                ClientWrite,
            ),
        )[0]
        _patch_created_at(db, "clients", cs.id, _utc_days_ago(cs.created_days_ago))

    for es in enquiry_specs:
        if db.get(Enquiry, es.id):
            continue
        enquiry_crud.stage_enquiry(db, strip_to_model(_build_enquiry_payload(es, alloc), EnquiryWrite))
        _patch_created_at(db, "enquiries", es.id, _utc_days_ago(es.created_days_ago))

    for qs in quote_specs:
        if db.get(Quotation, qs.id):
            continue
        quotation_crud.stage_quotation(db, strip_to_model(_build_quote_payload(qs, alloc), QuotationWrite))
        _patch_created_at(db, "quotations", qs.id, _utc_days_ago(qs.created_days_ago))

    for invs in invoice_specs:
        if db.get(Invoice, invs.id):
            continue
        invoice_crud.stage_invoice(
            db,
            strip_to_model(_build_invoice_payload(invs, alloc), InvoiceWrite),
            ensure_shipment=False,
        )
        _patch_created_at(db, "invoices", invs.id, _utc_days_ago(invs.created_days_ago))
        _patch_invoice_due(
            db,
            invs.id,
            date.today() + timedelta(days=invs.due_days_from_today),
        )

    db.commit()
    _invalidate_report_caches()

    sales_users = demo_staff_ids_for_role("sales") + demo_staff_ids_for_role("admin") + demo_staff_ids_for_role("boss")
    return {
        "ok": True,
        "version": RPT_VERSION,
        "replaced": replace,
        "staffUsersCreated": staff_created,
        "clients": len(client_specs),
        "enquiries": len(enquiry_specs),
        "quotations": len(quote_specs),
        "invoices": len(invoice_specs),
        "salesUsersCovered": len(sales_users),
        "hint": (
            "Open Reports → preset “All time” or “Year to date”. "
            "Use Sales focus dropdown as admin/boss to filter each demo rep."
        ),
    }


def remove_report_demo_data(db: Session) -> dict[str, Any]:
    _delete_report_rows(db)
    db.commit()
    _invalidate_report_caches()
    return {"ok": True, "removed": True}
