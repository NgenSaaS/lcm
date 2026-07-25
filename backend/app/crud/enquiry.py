"""Enquiry CRUD — reads from ``v_enquiries``, writes to ``enquiries`` + child tables."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, cast

from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

from app.crud.list_query import invalidate_list_cache, list_view_page, tenant_list_keys
from app.crud.pagination import MAX_LIST_LIMIT, PaginatedList, clamp_limit
from app.models import (
    Enquiry,
    EnquiryCargoLine,
    EnquiryLineItem,
    EnquiryLineItemPricingUser,
    EnquiryPricingQuote,
    EnquiryPricingUser,
    EnquiryServiceTag,
)
from app.schemas.enquiry import EnquiryWrite, LineItemWrite, PricingQuoteRow
from app.services.enquiry_normalize import normalize_enquiry_write
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id, with_tenant_filter

from app.crud.ids import new_id


def _tid() -> str:
    return get_current_tenant_id() or DEFAULT_TENANT_ID


def _list_keys() -> tuple[str, str]:
    return tenant_list_keys("enquiries")


def _view_row_to_api(row_id: str, data: dict[str, Any] | None) -> dict[str, Any]:
    d = dict(data or {})
    d["id"] = row_id
    return d


def _owned_enquiry(db: Session, enquiry_id: str) -> Enquiry | None:
    row = db.get(Enquiry, enquiry_id)
    if not row or row.tenant_id != _tid():
        return None
    return row


def count_enquiries(db: Session) -> int:
    q = with_tenant_filter(select(func.count()).select_from(Enquiry), Enquiry, _tid())
    return int(db.scalar(q) or 0)


def list_enquiries_page(
    db: Session,
    *,
    limit: int,
    offset: int = 0,
    cursor: str | None = None,
    client_id: str | None = None,
) -> PaginatedList:
    if client_id:
        return _list_enquiries_for_client_page(db, client_id=client_id, limit=limit)
    count_key, page_prefix = _list_keys()
    return list_view_page(
        db,
        view_name="v_enquiries_list",
        count_cache_key=count_key,
        page_cache_prefix=page_prefix,
        count_fn=count_enquiries,
        row_to_api=_view_row_to_api,
        limit=limit,
        offset=offset,
        cursor=cursor,
        tenant_table="enquiries",
    )


def _list_enquiries_for_client_page(
    db: Session, *, client_id: str, limit: int
) -> PaginatedList:
    """Dropdown helper — enquiries for one client (indexed on enquiries.client_id)."""
    limit = clamp_limit(limit)
    params: dict[str, Any] = {"client_id": client_id, "limit": limit + 1, "tid": _tid()}
    rows = list(
        db.execute(
            text(
                """
                SELECT v.id, v.data, v.created_at
                FROM v_enquiries_list v
                INNER JOIN enquiries e ON e.id = v.id
                WHERE e.client_id = :client_id AND e.tenant_id = :tid
                ORDER BY v.created_at DESC, v.id DESC
                LIMIT :limit
                """
            ),
            params,
        ).mappings()
    )
    has_more = len(rows) > limit
    if has_more:
        rows = rows[:limit]
    items = [_view_row_to_api(str(r["id"]), r["data"]) for r in rows]
    n = len(items)
    return {
        "items": items,
        "total": n,
        "limit": limit,
        "offset": 0,
        "hasMore": has_more,
        "nextCursor": None,
    }


def list_enquiries(db: Session) -> list[dict[str, Any]]:
    return list_enquiries_page(db, limit=MAX_LIST_LIMIT, offset=0)["items"]


def get_enquiry(db: Session, enquiry_id: str) -> dict[str, Any] | None:
    if not _owned_enquiry(db, enquiry_id):
        return None
    row = db.execute(
        text("SELECT id, data FROM v_enquiries WHERE id = :id"),
        {"id": enquiry_id},
    ).mappings().first()
    if not row:
        return None
    return _view_row_to_api(row["id"], row["data"])


def _n(v: str | None) -> str | None:
    if v is None or (isinstance(v, str) and not v.strip()):
        return None
    return v


def _parse_dt(v: datetime | str | None) -> datetime | None:
    if v is None:
        return None
    if isinstance(v, datetime):
        return v
    if isinstance(v, str):
        s = v.strip()
        if not s:
            return None
        if "T" in s and len(s) == 16 and s.count(":") == 1:
            s = s + ":00"
        if s.endswith("Z") and "T" in s:
            s = s.replace("Z", "+00:00", 1)
        try:
            return datetime.fromisoformat(s)
        except Exception:
            return None
    return None


def _apply_parent(e: Enquiry, p: EnquiryWrite) -> None:
    e.enquiry_id = _n(p.enquiry_id)
    e.inquiry_date = p.inquiry_date
    e.enquiry_template = _n(p.enquiry_template)
    e.service_type_code = _n(p.service_type)
    e.shipment_type_code = _n(p.shipment_type)
    e.mode_type_code = _n(p.mode_type)
    e.incoterm_code = _n(p.incoterms)
    e.priority_code = _n(p.priority)
    e.status_code = _n(p.status)
    e.enquiry_source_code = _n(p.source)
    e.sales_channel = _n(p.sales_channel)
    e.client_id = p.client_id
    e.customer_company_name = _n(p.customer_company_name)
    e.contact_person = _n(p.contact_person)
    e.contact_email = _n(p.contact_email)
    e.contact_phone = _n(p.contact_phone)
    e.gst_tax_id = _n(p.gst_tax_id)
    e.customer_type_code = _n(p.customer_type)
    e.origin_country_code = _n(p.origin_country)
    e.origin_state = _n(p.origin_state)
    e.origin_city = _n(p.origin_city)
    e.origin_port_code = _n(p.origin_port_code)
    e.pickup_address = _n(p.pickup_address)
    e.pickup_type_code = _n(p.pickup_type)
    e.dest_country_code = _n(p.dest_country)
    e.dest_state = _n(p.dest_state)
    e.dest_city = _n(p.dest_city)
    e.dest_port_code = _n(p.dest_port_code)
    e.delivery_address = _n(p.delivery_address)
    e.delivery_type_code = _n(p.delivery_type)
    e.commodity_description = _n(p.commodity_description)
    e.hs_code = _n(p.hs_code)
    e.cargo_category_code = _n(p.cargo_category)
    e.packaging_type_code = _n(p.packaging_type)
    e.num_packages = p.num_packages
    e.dim_length_cm = p.dim_length_cm
    e.dim_width_cm = p.dim_width_cm
    e.dim_height_cm = p.dim_height_cm
    e.gross_weight_kg = p.gross_weight_kg
    e.gross_weight_tons = p.gross_weight_tons
    e.net_weight_kg = p.net_weight_kg
    e.weight_per_package_kg = p.weight_per_package_kg
    e.volume_cbm = p.volume_cbm
    e.dimensions_description = _n(p.dimensions_description)
    e.cargo_readiness = _n(p.cargo_readiness)
    e.enquiry_remarks = _n(p.enquiry_remarks)
    e.required_schedule = _n(p.required_schedule)
    e.dangerous_goods = bool(p.dangerous_goods)
    e.un_number = _n(p.un_number)
    e.imo_class = _n(p.imo_class)
    e.temp_control_required = bool(p.temp_control_required)
    e.temp_range = _n(p.temp_range)
    e.insurance_required = bool(p.insurance_required)
    e.customs_clearance_origin = bool(p.customs_clearance_origin)
    e.customs_clearance_destination = bool(p.customs_clearance_destination)
    e.special_handling = _n(p.special_handling)
    e.air_chargeable_weight_kg = p.air_chargeable_weight_kg
    e.air_iata_code = _n(p.air_iata_code)
    e.air_preferred_airline = _n(p.air_preferred_airline)
    e.air_transit_time_req = _n(p.air_transit_time_req)
    e.air_awb_type_code = _n(p.air_awb_type)
    e.sea_container_type_code = _n(p.sea_container_type)
    e.sea_container_count = p.sea_container_count
    e.sea_load_type = _n(p.sea_load_type)
    e.sea_shipping_line_preference = _n(p.sea_shipping_line_preference)
    e.sea_free_days_required = _n(p.sea_free_days_required)
    e.sea_port_cutoff_date = _n(p.sea_port_cutoff_date)
    e.road_vehicle_type = _n(p.road_vehicle_type)
    e.road_load_type = _n(p.road_load_type)
    e.road_route_preference = _n(p.road_route_preference)
    e.road_transit_days = p.road_transit_days
    e.road_toll_permit_notes = _n(p.road_toll_permit_notes)
    e.ready_date = _n(p.ready_date)
    e.pickup_date = _n(p.pickup_date)
    e.expected_delivery_date = _n(p.expected_delivery_date)
    e.deadline_sla = _n(p.deadline_sla)
    e.target_budget = p.target_budget
    e.currency_code = _n(p.currency)
    e.payment_terms = _n(p.payment_terms)
    e.payment_collect_mode_code = _n(p.payment_collect_mode)
    e.attach_has_invoice = p.attach_has_invoice
    e.attach_has_packing_list = p.attach_has_packing_list
    e.attach_has_msds = p.attach_has_msds
    e.attach_other_notes = _n(p.attach_other_notes)
    e.sales_person_assigned = _n(p.sales_person_assigned)
    e.assigned_sales_user_id = _n(p.assigned_sales_user_id)
    e.branch_location = _n(p.branch_location)
    e.internal_notes = _n(p.internal_notes)
    e.follow_up_date = _n(p.follow_up_date)
    e.enquiry_received_at = _parse_dt(cast(Any, p.enquiry_received_at))
    e.quote_sent_at = _parse_dt(cast(Any, p.quote_sent_at))
    e.linked_quotation_id = _n(p.linked_quotation_id)
    e.linked_booking_id = _n(p.linked_booking_id)
    e.linked_shipment_id = _n(p.linked_shipment_id)
    e.linked_invoice_id = _n(p.linked_invoice_id)
    e.assigned_to = _n(p.assigned_to)
    e.route_pol_text = _n(p.route_pol_text)
    e.route_pod_text = _n(p.route_pod_text)
    e.enquiry_valid_until = _n(p.enquiry_valid_until)
    e.declared_value_usd = p.declared_value_usd
    now = datetime.now(timezone.utc)
    e.updated_at = now
    if e.created_at is None:  # type: ignore[comparison-overlap]
        e.created_at = now


def _delete_enquiry_children(db: Session, enquiry_id: str) -> None:
    li_ids = list(
        db.scalars(select(EnquiryLineItem.id).where(EnquiryLineItem.enquiry_id == enquiry_id)).all()
    )
    if li_ids:
        db.execute(
            delete(EnquiryLineItemPricingUser).where(EnquiryLineItemPricingUser.line_item_id.in_(li_ids))
        )
        db.execute(delete(EnquiryPricingQuote).where(EnquiryPricingQuote.line_item_id.in_(li_ids)))
    db.execute(delete(EnquiryPricingQuote).where(EnquiryPricingQuote.enquiry_id == enquiry_id))
    db.execute(delete(EnquiryLineItem).where(EnquiryLineItem.enquiry_id == enquiry_id))
    db.execute(delete(EnquiryCargoLine).where(EnquiryCargoLine.enquiry_id == enquiry_id))
    db.execute(delete(EnquiryPricingUser).where(EnquiryPricingUser.enquiry_id == enquiry_id))
    db.execute(delete(EnquiryServiceTag).where(EnquiryServiceTag.enquiry_id == enquiry_id))


def _persist_children(db: Session, enquiry_id: str, p: EnquiryWrite, *, tenant_id: str) -> None:
    for i, cl in enumerate(p.cargo_lines or []):
        row = EnquiryCargoLine(
            id=_n(cl.id) or new_id(),
            tenant_id=tenant_id,
            enquiry_id=enquiry_id,
            position=i,
            description=_n(cl.description),
            packaging_type_code=_n(cl.packaging_type),
            quantity=cl.quantity,
            gross_weight_kg=cl.gross_weight_kg,
            volume_cbm=cl.volume_cbm,
            dimensions_cm=_n(cl.dimensions_cm),
        )
        db.add(row)

    li_id_map: dict[str, str] = {}
    for i, li in enumerate(p.line_items or []):
        lid = _n(li.id) or new_id()
        for key in (li.id, lid):
            if key:
                li_id_map[str(key)] = lid
        db.add(
            EnquiryLineItem(
                id=lid,
                tenant_id=tenant_id,
                enquiry_id=enquiry_id,
                position=i,
                description=li.description,
                quantity=max(1, int(li.quantity or 1)),
            )
        )
        for uid in li.assigned_pricing_user_ids or []:
            if uid:
                db.add(
                    EnquiryLineItemPricingUser(
                        tenant_id=tenant_id, line_item_id=lid, user_id=uid
                    )
                )

    pbu = p.pricing_by_user or {}
    pricing_user_ids = {u for u in (p.assigned_pricing_user_ids or []) if u} | {u for u in pbu if u}
    for uid in pricing_user_ids:
        db.add(EnquiryPricingUser(tenant_id=tenant_id, enquiry_id=enquiry_id, user_id=uid))

    for t in p.additional_service_tags or []:
        tt = (t or "").strip()
        if tt:
            db.add(
                EnquiryServiceTag(tenant_id=tenant_id, enquiry_id=enquiry_id, tag=tt[:128])
            )

    for user_id, by_li in pbu.items():
        for line_key, quotes in (by_li or {}).items():
            target_lid = li_id_map.get(str(line_key), str(line_key))
            for pos, q in enumerate(quotes or []):
                pr = q if isinstance(q, PricingQuoteRow) else PricingQuoteRow.model_validate(q)
                db.add(
                    EnquiryPricingQuote(
                        id=_n(pr.id) or new_id(),
                        tenant_id=tenant_id,
                        enquiry_id=enquiry_id,
                        line_item_id=target_lid,
                        user_id=user_id,
                        position=pos,
                        label=_n(pr.label),
                        amount=pr.amount,
                        currency_code=_n(pr.currency),
                    )
                )


def stage_enquiry(db: Session, p: EnquiryWrite) -> str:
    """Insert enquiry + children without commit (batch demo seed)."""
    tid = _tid()
    eid = (p.id or "").strip() or new_id()
    e = Enquiry(id=eid, tenant_id=tid)
    _apply_parent(e, p)
    db.add(e)
    _persist_children(db, eid, p, tenant_id=tid)
    return eid


def create_enquiry(db: Session, p: EnquiryWrite) -> dict[str, Any]:
    p = normalize_enquiry_write(p)
    tid = _tid()
    eid = (p.id or "").strip() or new_id()
    e = Enquiry(id=eid, tenant_id=tid)
    _apply_parent(e, p)
    db.add(e)
    _persist_children(db, eid, p, tenant_id=tid)
    db.commit()
    db.refresh(e)
    invalidate_list_cache(*_list_keys())
    g = get_enquiry(db, eid)
    assert g is not None
    return g


def append_enquiry_line_items(
    db: Session, enquiry_id: str, items: list[LineItemWrite]
) -> dict[str, Any]:
    """Append pricing line items to an existing enquiry (bulk import)."""
    if not items:
        raise ValueError("at least one line item is required")
    e = _owned_enquiry(db, enquiry_id)
    if not e:
        raise ValueError(f"enquiry not found: {enquiry_id}")

    tid = e.tenant_id
    max_pos = db.scalar(
        select(func.coalesce(func.max(EnquiryLineItem.position), -1)).where(
            EnquiryLineItem.enquiry_id == enquiry_id
        )
    )
    next_pos = int(max_pos if max_pos is not None else -1) + 1

    pricing_user_ids: set[str] = set()
    for i, li in enumerate(items):
        desc = (li.description or "").strip()
        if not desc:
            raise ValueError("line item description is required")
        lid = _n(li.id) or new_id()
        db.add(
            EnquiryLineItem(
                id=lid,
                tenant_id=tid,
                enquiry_id=enquiry_id,
                position=next_pos + i,
                description=desc,
                quantity=max(1, int(li.quantity or 1)),
            )
        )
        for uid in li.assigned_pricing_user_ids or []:
            if uid:
                pricing_user_ids.add(uid)
                db.add(
                    EnquiryLineItemPricingUser(
                        tenant_id=tid, line_item_id=lid, user_id=uid
                    )
                )

    existing_pricing_users = set(
        db.scalars(
            select(EnquiryPricingUser.user_id).where(EnquiryPricingUser.enquiry_id == enquiry_id)
        ).all()
    )
    for uid in pricing_user_ids:
        if uid not in existing_pricing_users:
            db.add(EnquiryPricingUser(tenant_id=tid, enquiry_id=enquiry_id, user_id=uid))

    e.updated_at = datetime.now(timezone.utc)
    db.commit()
    invalidate_list_cache(*_list_keys())
    g = get_enquiry(db, enquiry_id)
    assert g is not None
    return g


def replace_enquiry(db: Session, enquiry_id: str, p: EnquiryWrite) -> dict[str, Any] | None:
    p = normalize_enquiry_write(p)
    e = _owned_enquiry(db, enquiry_id)
    if not e:
        return None
    _apply_parent(e, p)
    _delete_enquiry_children(db, enquiry_id)
    db.flush()
    _persist_children(db, enquiry_id, p, tenant_id=e.tenant_id)
    db.commit()
    db.refresh(e)
    invalidate_list_cache(*_list_keys())
    g = get_enquiry(db, enquiry_id)
    assert g is not None
    return g


def delete_enquiry(db: Session, enquiry_id: str) -> bool:
    e = _owned_enquiry(db, enquiry_id)
    if not e:
        return False
    db.delete(e)
    db.commit()
    invalidate_list_cache(*_list_keys())
    return True
