"""
Curated CRM rows for management report demos (``rpt_*`` ids).

Separate from ``sample_*`` / ``bulk_*`` demo seed — run via CLI only:
  python backend/scripts/seed_report_demo_data.py [--force]

Covers all Reports page tabs: executive KPIs, sales leaderboard (every sales/admin/boss
user), pipeline dimensions, financial AR, client revenue, operations mix, pricing workload,
and conversion / cycle-time metrics. Dates span the last 12 months so YTD and preset ranges
show meaningful charts.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session

from app.business_code import CodeAllocator
from app.crud import client as client_crud
from app.crud import enquiry as enquiry_crud
from app.crud import invoice as invoice_crud
from app.crud import quotation as quotation_crud
from app.demo_image_urls import dicebear_company_logo
from app.demo_seed import (
    ClientRow,
    EnquiryRow,
    InvoiceRow,
    QuotationRow,
    _build_pricing_by_user,
    _invalidate_crm_list_caches,
    _seed_rows_batched,
)
from app.demo_users import (
    DEMO_STAFF_BY_ID,
    commit_demo_staff_users,
    demo_pricing_user_ids,
    demo_staff_ids_for_role,
)
from app.models import Client, Enquiry, Invoice, Quotation, Shipment
from app.schemas.client import ClientWrite
from app.schemas.enquiry import EnquiryWrite
from app.schemas.invoice import InvoiceWrite
from app.schemas.quotation import QuotationWrite
from app.seed_marshal import strip_to_model

REPORT_VERSION = "v1"

RPT_CLI_PREFIX = "rpt_cli_"
RPT_ENQ_PREFIX = "rpt_enq_"
RPT_Q_PREFIX = "rpt_q_"
RPT_INV_PREFIX = "rpt_inv_"

_CLIENT_COUNT = 10

_ENQUIRY_STATUSES = ("New", "In Progress", "Quoted", "Closed")
_SERVICES = ("air", "sea", "road", "multimodal")
_TEMPLATES = ("air_export", "sea_import", "others")
_SHIPMENTS = ("export", "import", "domestic")
_CHANNELS = ("direct", "partner", "")
_CUSTOMER_TYPES = ("shipper", "consignee", "agent")
_QUOTE_STATUSES = ("Draft", "Sent", "Accepted", "Rejected")
_PAYMENT_STATUSES = ("Paid", "Pending", "Overdue")
_PAYMENT_METHODS = ("Bank transfer", "SEPA", "Wire", "Credit card")

_ORIGIN_DEST = (
    ("Chicago", "US", "Frankfurt", "DE"),
    ("Shanghai", "CN", "Rotterdam", "NL"),
    ("Mumbai", "IN", "Dubai", "AE"),
    ("Singapore", "SG", "Sydney", "AU"),
    ("Los Angeles", "US", "Tokyo", "JP"),
    ("Hamburg", "DE", "Antwerp", "BE"),
    ("Busan", "KR", "Felixstowe", "GB"),
    ("São Paulo", "BR", "Miami", "US"),
    ("Paris", "FR", "Berlin", "DE"),
    ("Toronto", "CA", "Chicago", "US"),
)

# Spread activity across ~11 months (fits YTD + last_12 presets).
_DAYS_AGO_SPREAD = (
    5, 12, 20, 28, 38, 52, 68, 85, 102, 118, 135, 152, 168, 185, 205, 230, 260, 290, 320, 350,
)


@dataclass(frozen=True, slots=True)
class _ReportScenario:
    idx: int
    sales_user_id: str
    pricing_user_ids: tuple[str, ...]
    days_ago: int
    enquiry_status: str
    service: str
    template: str
    shipment: str
    channel: str
    customer_type: str
    origin_idx: int
    quote_status: str | None
    quote_lag_days: int
    invoice_payment: str | None
    invoice_lag_days: int
    partial_paid_ratio: float
    due_days_from_created: int
    budget: float
    payment_method: str | None = None


def _sales_team_ids() -> tuple[str, ...]:
    return (
        demo_staff_ids_for_role("sales")
        + demo_staff_ids_for_role("admin")
        + demo_staff_ids_for_role("boss")
    )


def _iso_days_ago(days_ago: int) -> str:
    return (date.today() - timedelta(days=max(0, days_ago))).isoformat()


def _iso_offset(base_days_ago: int, offset: int) -> str:
    return (date.today() - timedelta(days=max(0, base_days_ago - offset))).isoformat()


def report_demo_data_status(db: Session) -> dict[str, Any]:
    hit = db.scalar(select(Client.id).where(Client.id.like(f"{RPT_CLI_PREFIX}%")).limit(1))
    return {
        "installed": hit is not None,
        "version": REPORT_VERSION if hit else None,
    }


def _delete_report_demo(db: Session) -> None:
    db.execute(delete(Shipment).where(Shipment.invoice_id.like(f"{RPT_INV_PREFIX}%")))
    db.execute(delete(Shipment).where(Shipment.client_id.like(f"{RPT_CLI_PREFIX}%")))
    db.execute(
        delete(Invoice).where(
            or_(Invoice.id.like(f"{RPT_INV_PREFIX}%"), Invoice.client_id.like(f"{RPT_CLI_PREFIX}%"))
        )
    )
    db.execute(
        delete(Quotation).where(
            or_(Quotation.id.like(f"{RPT_Q_PREFIX}%"), Quotation.client_id.like(f"{RPT_CLI_PREFIX}%"))
        )
    )
    db.execute(
        delete(Enquiry).where(
            or_(Enquiry.id.like(f"{RPT_ENQ_PREFIX}%"), Enquiry.client_id.like(f"{RPT_CLI_PREFIX}%"))
        )
    )
    db.execute(delete(Client).where(Client.id.like(f"{RPT_CLI_PREFIX}%")))


def _report_clients() -> list[ClientRow]:
    rows: list[ClientRow] = []
    for i in range(1, _CLIENT_COUNT + 1):
        cid = f"{RPT_CLI_PREFIX}{i:03d}"
        o_city, o_ct, _, _ = _ORIGIN_DEST[(i - 1) % len(_ORIGIN_DEST)]
        name = f"Report Demo Client {i:03d}"
        company = f"{name} ({o_city})"
        created = _iso_days_ago(320 - (i * 7))
        rows.append(
            ClientRow(
                id=cid,
                data={
                    "clientName": name,
                    "companyName": company,
                    "email": f"report-client-{i:03d}@demo-logistics.example",
                    "phone": f"+1-555-7{i:02d}-{(i * 131) % 10000:04d}",
                    "city": o_city,
                    "country": o_ct,
                    "industry": "Manufacturing",
                    "contactPersonName": f"Report Contact {i}",
                    "contactPersonEmail": f"report-contact-{i:03d}@demo-logistics.example",
                    "status": "Active",
                    "createdAt": created,
                    "logoUrl": dicebear_company_logo(company),
                    "logoAlt": f"{company} logo",
                },
            )
        )
    return rows


def _build_scenarios() -> list[_ReportScenario]:
    sales_team = _sales_team_ids()
    pricing_pool = list(demo_pricing_user_ids()) or ["u_pricing1"]
    scenarios: list[_ReportScenario] = []
    idx = 0

    # Per sales-team user: three enquiries with quotes/invoices for leaderboard + YTD.
    for user_idx, sales_id in enumerate(sales_team):
        for slot in range(3):
            idx += 1
            days_ago = _DAYS_AGO_SPREAD[(user_idx * 3 + slot) % len(_DAYS_AGO_SPREAD)]
            quote_status = _QUOTE_STATUSES[(idx + slot) % len(_QUOTE_STATUSES)]
            inv_payment: str | None
            if quote_status in ("Accepted", "Sent"):
                inv_payment = _PAYMENT_STATUSES[idx % len(_PAYMENT_STATUSES)]
            elif quote_status == "Rejected":
                inv_payment = None
            else:
                inv_payment = None
            scenarios.append(
                _ReportScenario(
                    idx=idx,
                    sales_user_id=sales_id,
                    pricing_user_ids=(pricing_pool[(user_idx + slot) % len(pricing_pool)],),
                    days_ago=days_ago,
                    enquiry_status=_ENQUIRY_STATUSES[slot % len(_ENQUIRY_STATUSES)],
                    service=_SERVICES[idx % len(_SERVICES)],
                    template=_TEMPLATES[idx % len(_TEMPLATES)],
                    shipment=_SHIPMENTS[idx % len(_SHIPMENTS)],
                    channel=_CHANNELS[idx % len(_CHANNELS)],
                    customer_type=_CUSTOMER_TYPES[idx % len(_CUSTOMER_TYPES)],
                    origin_idx=(user_idx + slot) % len(_ORIGIN_DEST),
                    quote_status=quote_status,
                    quote_lag_days=2 + (idx % 5),
                    invoice_payment=inv_payment,
                    invoice_lag_days=5 + (idx % 8),
                    partial_paid_ratio=0.45 if inv_payment == "Pending" and idx % 4 == 0 else 0.0,
                    due_days_from_created=30 - (idx % 45),
                    budget=float(4000 + (idx * 791) % 75000),
                )
            )

    # Ensure every pricing user appears on at least two enquiries (pricing workload tab).
    for p_idx, pricing_id in enumerate(pricing_pool):
        for slot in range(2):
            idx += 1
            sales_id = sales_team[(p_idx + slot) % len(sales_team)]
            days_ago = _DAYS_AGO_SPREAD[(idx + 4) % len(_DAYS_AGO_SPREAD)]
            scenarios.append(
                _ReportScenario(
                    idx=idx,
                    sales_user_id=sales_id,
                    pricing_user_ids=(pricing_id, pricing_pool[(p_idx + 1) % len(pricing_pool)]),
                    days_ago=days_ago,
                    enquiry_status="In Progress" if slot == 0 else "Quoted",
                    service=_SERVICES[(p_idx + slot) % len(_SERVICES)],
                    template=_TEMPLATES[(p_idx + slot) % len(_TEMPLATES)],
                    shipment=_SHIPMENTS[(p_idx + slot) % len(_SHIPMENTS)],
                    channel="direct",
                    customer_type="agent",
                    origin_idx=(p_idx + slot + 3) % len(_ORIGIN_DEST),
                    quote_status="Sent" if slot else "Draft",
                    quote_lag_days=3,
                    invoice_payment="Paid" if slot else None,
                    invoice_lag_days=6,
                    partial_paid_ratio=0.0,
                    due_days_from_created=21,
                    budget=float(9000 + p_idx * 1200),
                )
            )

    # AR aging + overdue coverage (open invoices in each bucket).
    aging_offsets = (5, 20, 45, 75, 100)
    for bucket_idx, past_due in enumerate(aging_offsets):
        idx += 1
        sales_id = sales_team[bucket_idx % len(sales_team)]
        scenarios.append(
            _ReportScenario(
                idx=idx,
                sales_user_id=sales_id,
                pricing_user_ids=(pricing_pool[bucket_idx % len(pricing_pool)],),
                days_ago=120 + bucket_idx * 8,
                enquiry_status="Closed",
                service="sea",
                template="sea_import",
                shipment="import",
                channel="partner",
                customer_type="consignee",
                origin_idx=bucket_idx % len(_ORIGIN_DEST),
                quote_status="Accepted",
                quote_lag_days=4,
                invoice_payment="Overdue" if bucket_idx % 2 == 0 else "Pending",
                invoice_lag_days=7,
                partial_paid_ratio=0.0,
                due_days_from_created=-past_due,
                budget=float(15000 + bucket_idx * 500),
            )
        )

    # Payment method variety.
    for method_idx, method in enumerate(_PAYMENT_METHODS):
        idx += 1
        sales_id = sales_team[method_idx % len(sales_team)]
        scenarios.append(
            _ReportScenario(
                idx=idx,
                sales_user_id=sales_id,
                pricing_user_ids=(pricing_pool[method_idx % len(pricing_pool)],),
                days_ago=_DAYS_AGO_SPREAD[(method_idx + 2) % len(_DAYS_AGO_SPREAD)],
                enquiry_status="Quoted",
                service=_SERVICES[(method_idx + 1) % len(_SERVICES)],
                template="others",
                shipment="domestic",
                channel="direct",
                customer_type="shipper",
                origin_idx=method_idx % len(_ORIGIN_DEST),
                quote_status="Accepted",
                quote_lag_days=3,
                invoice_payment="Paid",
                invoice_lag_days=5,
                partial_paid_ratio=0.0,
                due_days_from_created=14,
                budget=float(6000 + method_idx * 900),
                payment_method=method,
            )
        )

    return scenarios


def _scenario_payment_method(scenario: _ReportScenario) -> str:
    if scenario.payment_method:
        return scenario.payment_method
    return _PAYMENT_METHODS[scenario.idx % len(_PAYMENT_METHODS)]


def _build_report_chain(
    alloc: CodeAllocator,
    scenarios: list[_ReportScenario],
) -> tuple[list[EnquiryRow], list[QuotationRow], list[InvoiceRow]]:
    enquiries: list[EnquiryRow] = []
    quotations: list[QuotationRow] = []
    invoices: list[InvoiceRow] = []

    for sc in scenarios:
        enq_id = f"{RPT_ENQ_PREFIX}{sc.idx:03d}"
        cid = f"{RPT_CLI_PREFIX}{((sc.idx - 1) % _CLIENT_COUNT) + 1:03d}"
        o_city, o_ct, d_city, d_ct = _ORIGIN_DEST[sc.origin_idx]
        sales_name = DEMO_STAFF_BY_ID[sc.sales_user_id]["name"]
        created = _iso_days_ago(sc.days_ago)
        currency = "EUR" if sc.origin_idx % 3 == 1 else "USD"
        line_id = f"li_rpt_{sc.idx:03d}"
        line_items = [
            {
                "id": line_id,
                "description": f"{sc.service.title()} lane — report demo #{sc.idx}",
                "quantity": 1,
                "assignedPricingUserIds": list(sc.pricing_user_ids),
            }
        ]
        pricing_by_user = _build_pricing_by_user(
            f"rpt_{sc.idx:03d}",
            line_items,
            list(sc.pricing_user_ids),
            currency,
            status=sc.enquiry_status,
            seed=5000 + sc.idx,
        )
        enquiries.append(
            EnquiryRow(
                id=enq_id,
                data={
                    "enquiryId": alloc.allocate("enquiry", on_date=date.fromisoformat(created)),
                    "inquiryDate": created,
                    "enquiryTemplate": sc.template,
                    "salesChannel": sc.channel,
                    "status": sc.enquiry_status,
                    "serviceType": sc.service,
                    "modeType": "Express",
                    "shipmentType": sc.shipment,
                    "priority": "Normal",
                    "originCity": o_city,
                    "originCountry": o_ct,
                    "destCity": d_city,
                    "destCountry": d_ct,
                    "commodityDescription": f"Report showcase cargo #{sc.idx}",
                    "targetBudget": sc.budget,
                    "expectedValue": sc.budget,
                    "currency": currency,
                    "clientId": cid,
                    "customerCompanyName": f"Report Demo Client {((sc.idx - 1) % _CLIENT_COUNT) + 1:03d}",
                    "contactPerson": f"Contact {sc.idx}",
                    "contactEmail": f"report-enq-{sc.idx:03d}@demo-logistics.example",
                    "assignedSalesUserId": sc.sales_user_id,
                    "salesPersonAssigned": sales_name,
                    "customerType": sc.customer_type,
                    "lineItems": line_items,
                    "assignedPricingUserIds": list(sc.pricing_user_ids),
                    "pricingByUser": pricing_by_user,
                    "createdAt": created,
                },
            )
        )

        if not sc.quote_status:
            continue

        q_created = _iso_offset(sc.days_ago, sc.quote_lag_days)
        q_amount = round(sc.budget * 0.92, 2)
        q_id = f"{RPT_Q_PREFIX}{sc.idx:03d}"
        quotations.append(
            QuotationRow(
                id=q_id,
                data={
                    "quoteId": alloc.allocate("quotation", on_date=date.fromisoformat(q_created)),
                    "clientId": cid,
                    "enquiryId": enq_id,
                    "status": sc.quote_status,
                    "currency": currency,
                    "discount": 0,
                    "items": [{"name": f"Freight — report #{sc.idx}", "quantity": 1, "price": q_amount, "taxPercent": 0}],
                    "subtotal": q_amount,
                    "taxTotal": 0,
                    "total": q_amount,
                    "finalAmount": q_amount,
                    "createdAt": q_created,
                },
            )
        )

        if not sc.invoice_payment:
            continue

        inv_created = _iso_offset(sc.days_ago, sc.quote_lag_days + sc.invoice_lag_days)
        inv_id = f"{RPT_INV_PREFIX}{sc.idx:03d}"
        quote_display = quotations[-1].data["quoteId"]
        total = q_amount
        paid = total if sc.invoice_payment == "Paid" else 0.0
        if sc.partial_paid_ratio > 0:
            paid = round(total * sc.partial_paid_ratio, 2)
        due_amt = round(max(0.0, total - paid), 2)
        pay_status = sc.invoice_payment
        if pay_status == "Pending" and paid > 0:
            pay_status = "Pending"
        inv_created_date = date.fromisoformat(inv_created)
        due_date = (inv_created_date + timedelta(days=sc.due_days_from_created)).isoformat()
        invoices.append(
            InvoiceRow(
                id=inv_id,
                data={
                    "invoiceId": alloc.allocate("invoice", on_date=inv_created_date),
                    "clientId": cid,
                    "quoteId": quote_display,
                    "items": [{"name": f"Invoice line — report #{sc.idx}", "quantity": 1, "price": total, "taxPercent": 0}],
                    "totalAmount": total,
                    "paidAmount": paid,
                    "dueAmount": due_amt,
                    "paymentStatus": pay_status,
                    "paymentMethod": _scenario_payment_method(sc),
                    "dueDate": due_date,
                    "createdAt": inv_created,
                },
            )
        )

    return enquiries, quotations, invoices


def seed_report_demo_data(
    db: Session,
    *,
    replace: bool = False,
    code_conventions: dict[str, Any] | None = None,
    code_counters: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """
    Insert ``rpt_*`` rows tailored for the Reports page. Does not touch ``sample_*`` demo data.

    Human ``enquiryId`` / ``quoteId`` / ``invoiceId`` values follow configured document numbering
    when ``code_conventions`` / ``code_counters`` are supplied (same as ``seed_demo_data``).
    """
    status = report_demo_data_status(db)
    if status["installed"] and not replace:
        staff_created = commit_demo_staff_users(db)
        return {
            "ok": False,
            "installed": True,
            "detail": "Report demo data already installed. Use replace=true (--force) to refresh.",
            "staffUsersCreated": staff_created,
        }

    if replace or status["installed"]:
        _delete_report_demo(db)
        db.commit()

    staff_created = commit_demo_staff_users(db)
    from app.seed_document_numbering import resolve_seed_document_numbering

    conv, counters = resolve_seed_document_numbering(
        db,
        code_conventions=code_conventions,
        code_counters=code_counters,
    )
    alloc = CodeAllocator.from_settings(conv, counters)
    scenarios = _build_scenarios()

    for row in _report_clients():
        if db.get(Client, row.id):
            continue
        client_crud.create_client(db, strip_to_model({**row.data, "id": row.id}, ClientWrite))

    enq_rows, q_rows, inv_rows = _build_report_chain(alloc, scenarios)

    def _stage_invoice_no_shipment(db_sess: Session, payload: InvoiceWrite) -> str:
        return invoice_crud.stage_invoice(db_sess, payload, ensure_shipment=False)

    enq_inserted = _seed_rows_batched(db, enq_rows, Enquiry, enquiry_crud.stage_enquiry, EnquiryWrite)
    q_inserted = _seed_rows_batched(db, q_rows, Quotation, quotation_crud.stage_quotation, QuotationWrite)
    inv_inserted = _seed_rows_batched(db, inv_rows, Invoice, _stage_invoice_no_shipment, InvoiceWrite)

    db.commit()
    _invalidate_crm_list_caches()

    sales_team = _sales_team_ids()
    pricing_users = demo_pricing_user_ids()
    return {
        "ok": True,
        "installed": True,
        "replaced": replace,
        "version": REPORT_VERSION,
        "staffUsersCreated": staff_created,
        "clients": len(_report_clients()),
        "enquiries": enq_inserted,
        "quotations": q_inserted,
        "invoices": inv_inserted,
        "scenarios": len(scenarios),
        "salesTeamUsersCovered": len(sales_team),
        "pricingUsersCovered": len(pricing_users),
    }


def remove_report_demo_data(db: Session) -> dict[str, Any]:
    """Remove all ``rpt_*`` CRM rows; does not affect ``sample_*`` / ``bulk_*`` demo data."""
    _delete_report_demo(db)
    db.commit()
    _invalidate_crm_list_caches()
    return {"ok": True, "installed": False}
