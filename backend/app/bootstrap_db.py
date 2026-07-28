"""
Schema bootstrap helpers — lookup-row seeding plus ``CREATE OR REPLACE VIEW``
statements that build the legacy JSON document shape from normalized tables.

Called from :func:`app.main.lifespan` and from the test conftest after
``Base.metadata.create_all`` so the runtime always has a consistent set of
``lk_*`` rows and ``v_*`` views regardless of whether Alembic has run.
"""
from __future__ import annotations

import logging

from sqlalchemy import text
from sqlalchemy.engine import Connection, Engine

from app.lookup_data import MODE_TYPES, SHIPMENT_TRACKING_LOOKUP_TABLE, SIMPLE_LOOKUP_TABLES

_log = logging.getLogger(__name__)


def _insert_simple_lookup(conn: Connection, table: str, rows: list[tuple[str, str, int]]) -> None:
    if not rows:
        return
    conn.execute(
        text(
            f"INSERT INTO {table} (code, label, sort_order) "
            "VALUES (:code, :label, :sort_order) "
            "ON CONFLICT (code) DO UPDATE SET "
            "label = EXCLUDED.label, sort_order = EXCLUDED.sort_order"
        ),
        [{"code": c, "label": label, "sort_order": s} for c, label, s in rows],
    )


def _table_exists(conn: Connection, table_name: str) -> bool:
    row = conn.execute(
        text(
            "SELECT EXISTS ("
            "  SELECT 1 FROM information_schema.tables "
            "  WHERE table_schema = 'public' AND table_name = :name"
            ")"
        ),
        {"name": table_name},
    ).scalar()
    return bool(row)


def seed_lookup_tables(conn: Connection) -> None:
    """Idempotent upsert of lookup rows for tables created through migration 004."""
    for table, rows in SIMPLE_LOOKUP_TABLES.items():
        _insert_simple_lookup(conn, table, rows)
    if MODE_TYPES:
        conn.execute(
            text(
                "INSERT INTO lk_mode_type (code, label, service_type_code, sort_order) "
                "VALUES (:code, :label, :service_type_code, :sort_order) "
                "ON CONFLICT (code) DO UPDATE SET "
                "label = EXCLUDED.label, service_type_code = EXCLUDED.service_type_code, "
                "sort_order = EXCLUDED.sort_order"
            ),
            [
                {"code": c, "label": lbl, "service_type_code": svc, "sort_order": s}
                for c, lbl, svc, s in MODE_TYPES
            ],
        )


def seed_shipment_tracking_lookups(conn: Connection) -> None:
    """Upsert shipment tracking statuses after migration 005 (table may be absent during 004)."""
    for table, rows in SHIPMENT_TRACKING_LOOKUP_TABLE.items():
        if not _table_exists(conn, table):
            continue
        _insert_simple_lookup(conn, table, rows)


# ---------------------------------------------------------------------------
# View SQL — emits a `data` JSONB column matching the legacy API JSON shape.
# ---------------------------------------------------------------------------

_V_CLIENTS = """
CREATE OR REPLACE VIEW v_clients AS
SELECT
    c.id,
    c.created_at,
    c.updated_at,
    jsonb_build_object(
        'id', c.id,
        'clientName', c.client_name,
        'companyName', c.company_name,
        'logoUrl', c.logo_url,
        'logoAlt', c.logo_alt,
        'email', c.email,
        'phone', c.phone,
        'alternatePhone', c.alternate_phone,
        'address', c.address,
        'city', c.city,
        'state', c.state,
        'country', c.country_code,
        'gstTaxId', c.gst_tax_id,
        'iecCode', c.iec_code,
        'industry', c.industry,
        'contactPersonName', c.contact_person_name,
        'contactPersonRole', c.contact_person_role,
        'contactPersonEmail', c.contact_person_email,
        'notes', c.notes,
        'status', c.status,
        'createdAt', to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(c.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) AS data
FROM clients c;
"""


_V_ENQUIRIES = """
CREATE OR REPLACE VIEW v_enquiries AS
SELECT
    e.id,
    e.created_at,
    e.updated_at,
    (
    jsonb_build_object(
        'id', e.id,
        'enquiryId', e.enquiry_id,
        'inquiryDate', to_char(e.inquiry_date, 'YYYY-MM-DD'),
        'enquiryTemplate', e.enquiry_template,
        'serviceType', e.service_type_code,
        'shipmentType', e.shipment_type_code,
        'modeType', e.mode_type_code,
        'incoterms', e.incoterm_code,
        'priority', e.priority_code,
        'status', e.status_code,
        'source', e.enquiry_source_code,
        'salesChannel', e.sales_channel,
        'clientId', e.client_id,
        'customerCompanyName', e.customer_company_name,
        'contactPerson', e.contact_person,
        'contactEmail', e.contact_email,
        'contactPhone', e.contact_phone,
        'gstTaxId', e.gst_tax_id,
        'customerType', e.customer_type_code,
        'originCountry', e.origin_country_code,
        'originState', e.origin_state,
        'originCity', e.origin_city,
        'originPortCode', e.origin_port_code,
        'pickupAddress', e.pickup_address,
        'pickupType', e.pickup_type_code,
        'destCountry', e.dest_country_code,
        'destState', e.dest_state,
        'destCity', e.dest_city,
        'destPortCode', e.dest_port_code,
        'deliveryAddress', e.delivery_address,
        'deliveryType', e.delivery_type_code,
        'commodityDescription', e.commodity_description,
        'description', e.commodity_description,
        'hsCode', e.hs_code,
        'cargoCategory', e.cargo_category_code,
        'packagingType', e.packaging_type_code,
        'numPackages', e.num_packages,
        'dimLengthCm', e.dim_length_cm,
        'dimWidthCm', e.dim_width_cm,
        'dimHeightCm', e.dim_height_cm,
        'grossWeightKg', e.gross_weight_kg,
        'grossWeightTons', e.gross_weight_tons,
        'netWeightKg', e.net_weight_kg,
        'weightPerPackageKg', e.weight_per_package_kg,
        'volumeCbm', e.volume_cbm
    )
    || jsonb_build_object(
        'dimensionsDescription', e.dimensions_description,
        'cargoReadiness', e.cargo_readiness,
        'enquiryRemarks', e.enquiry_remarks,
        'requiredSchedule', e.required_schedule,
        'dangerousGoods', CASE WHEN e.dangerous_goods THEN 'yes' ELSE 'no' END,
        'unNumber', e.un_number,
        'imoClass', e.imo_class,
        'tempControlRequired', CASE WHEN e.temp_control_required THEN 'yes' ELSE 'no' END,
        'tempRange', e.temp_range,
        'insuranceRequired', CASE WHEN e.insurance_required THEN 'yes' ELSE 'no' END,
        'customsClearanceOrigin', CASE WHEN e.customs_clearance_origin THEN 'yes' ELSE 'no' END,
        'customsClearanceDestination', CASE WHEN e.customs_clearance_destination THEN 'yes' ELSE 'no' END,
        'specialHandling', e.special_handling,
        'airChargeableWeightKg', e.air_chargeable_weight_kg,
        'airIataCode', e.air_iata_code,
        'airPreferredAirline', e.air_preferred_airline,
        'airTransitTimeReq', e.air_transit_time_req,
        'airAwbType', e.air_awb_type_code,
        'seaContainerType', e.sea_container_type_code,
        'seaContainerCount', e.sea_container_count,
        'seaLoadType', e.sea_load_type,
        'seaShippingLinePreference', e.sea_shipping_line_preference,
        'seaFreeDaysRequired', e.sea_free_days_required,
        'seaPortCutoffDate', e.sea_port_cutoff_date,
        'roadVehicleType', e.road_vehicle_type,
        'roadLoadType', e.road_load_type,
        'roadRoutePreference', e.road_route_preference,
        'roadTransitDays', e.road_transit_days,
        'roadTollPermitNotes', e.road_toll_permit_notes,
        'readyDate', e.ready_date,
        'pickupDate', e.pickup_date,
        'expectedDeliveryDate', e.expected_delivery_date,
        'deadlineSla', e.deadline_sla,
        'targetBudget', e.target_budget,
        'expectedValue', e.target_budget
    )
    || jsonb_build_object(
        'currency', e.currency_code,
        'paymentTerms', e.payment_terms,
        'paymentCollectMode', e.payment_collect_mode_code,
        'attachHasInvoice', e.attach_has_invoice,
        'attachHasPackingList', e.attach_has_packing_list,
        'attachHasMsds', e.attach_has_msds,
        'attachOtherNotes', e.attach_other_notes,
        'salesPersonAssigned', e.sales_person_assigned,
        'assignedSalesUserId', e.assigned_sales_user_id,
        'branchLocation', e.branch_location,
        'internalNotes', e.internal_notes,
        'notes', e.internal_notes,
        'followUpDate', e.follow_up_date,
        'enquiryReceivedAt', CASE WHEN e.enquiry_received_at IS NULL THEN NULL
            ELSE to_char(e.enquiry_received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') END,
        'quoteSentAt', CASE WHEN e.quote_sent_at IS NULL THEN NULL
            ELSE to_char(e.quote_sent_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') END,
        'linkedQuotationId', e.linked_quotation_id,
        'linkedBookingId', e.linked_booking_id,
        'linkedShipmentId', e.linked_shipment_id,
        'linkedInvoiceId', e.linked_invoice_id,
        'assignedTo', e.assigned_to,
        'routePolText', e.route_pol_text,
        'routePodText', e.route_pod_text,
        'enquiryValidUntil', e.enquiry_valid_until,
        'declaredValueUsd', e.declared_value_usd,
        'createdAt', to_char(e.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(e.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    )
    || jsonb_build_object(
        'cargoLines', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', cl.id,
                'description', cl.description,
                'packagingType', cl.packaging_type_code,
                'quantity', cl.quantity,
                'grossWeightKg', cl.gross_weight_kg,
                'volumeCbm', cl.volume_cbm,
                'dimensionsCm', cl.dimensions_cm
            ) ORDER BY cl.position)
            FROM enquiry_cargo_lines cl WHERE cl.enquiry_id = e.id
        ), '[]'::jsonb),
        'lineItems', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', li.id,
                'description', li.description,
                'quantity', li.quantity,
                'assignedPricingUserIds', COALESCE((
                    SELECT jsonb_agg(lp.user_id ORDER BY lp.user_id)
                    FROM enquiry_line_item_pricing_users lp
                    WHERE lp.line_item_id = li.id
                ), '[]'::jsonb)
            ) ORDER BY li.position)
            FROM enquiry_line_items li WHERE li.enquiry_id = e.id
        ), '[]'::jsonb),
        'assignedPricingUserIds', COALESCE((
            SELECT jsonb_agg(epu.user_id ORDER BY epu.user_id)
            FROM enquiry_pricing_users epu WHERE epu.enquiry_id = e.id
        ), '[]'::jsonb),
        'additionalServiceTags', COALESCE((
            SELECT jsonb_agg(tag ORDER BY tag)
            FROM enquiry_service_tags WHERE enquiry_id = e.id
        ), '[]'::jsonb),
        'pricingByUser', COALESCE((
            SELECT jsonb_object_agg(t.user_id, t.by_user)
            FROM (
                SELECT user_id, jsonb_object_agg(line_item_id, prices) AS by_user
                FROM (
                    SELECT epq.user_id, epq.line_item_id,
                        jsonb_agg(jsonb_build_object(
                            'id', epq.id,
                            'label', epq.label,
                            'amount', epq.amount,
                            'currency', epq.currency_code
                        ) ORDER BY epq."position") AS prices
                    FROM enquiry_pricing_quotes epq
                    WHERE epq.enquiry_id = e.id
                    GROUP BY epq.user_id, epq.line_item_id
                ) inner_prices
                GROUP BY user_id
            ) t
        ), '{}'::jsonb)
    )
    ) AS data
FROM enquiries e;
"""


# Lightweight list views — no line-item / pricing aggregates (used by paginated list APIs).
_V_ENQUIRIES_LIST = """
CREATE OR REPLACE VIEW v_enquiries_list AS
SELECT
    e.id,
    e.created_at,
    e.updated_at,
    jsonb_build_object(
        'id', e.id,
        'enquiryId', e.enquiry_id,
        'clientId', e.client_id,
        'clientName', COALESCE(NULLIF(TRIM(c.company_name), ''), c.client_name),
        'serviceType', e.service_type_code,
        'source', e.enquiry_source_code,
        'priority', e.priority_code,
        'status', e.status_code,
        'expectedValue', e.target_budget,
        'followUpDate', e.follow_up_date,
        'assignedSalesUserId', e.assigned_sales_user_id,
        'assignedTo', e.assigned_to,
        'createdAt', to_char(e.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(e.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'assignedPricingUserIds', COALESCE((
            SELECT jsonb_agg(epu.user_id ORDER BY epu.user_id)
            FROM enquiry_pricing_users epu WHERE epu.enquiry_id = e.id
        ), '[]'::jsonb)
    ) AS data
FROM enquiries e
LEFT JOIN clients c ON c.id = e.client_id;
"""


_V_QUOTATIONS_LIST = """
CREATE OR REPLACE VIEW v_quotations_list AS
SELECT
    q.id,
    q.created_at,
    q.updated_at,
    jsonb_build_object(
        'id', q.id,
        'quoteId', q.quote_id,
        'clientId', q.client_id,
        'clientName', COALESCE(NULLIF(TRIM(c.company_name), ''), c.client_name),
        'enquiryId', q.enquiry_id,
        'status', q.status_code,
        'currency', q.currency_code,
        'finalAmount', q.final_amount,
        'total', q.total,
        'createdAt', to_char(q.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(q.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) AS data
FROM quotations q
LEFT JOIN clients c ON c.id = q.client_id;
"""


_V_INVOICES_LIST = """
CREATE OR REPLACE VIEW v_invoices_list AS
SELECT
    i.id,
    i.created_at,
    i.updated_at,
    jsonb_build_object(
        'id', i.id,
        'invoiceId', i.invoice_id,
        'clientId', i.client_id,
        'clientName', COALESCE(NULLIF(TRIM(c.company_name), ''), c.client_name),
        'quoteId', i.quote_id_text,
        'totalAmount', i.total_amount,
        'paidAmount', i.paid_amount,
        'dueAmount', i.due_amount,
        'paymentStatus', i.payment_status_code,
        'paymentMethod', i.payment_method,
        'currency', i.currency_code,
        'dueDate', i.due_date,
        'createdAt', to_char(i.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(i.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) AS data
FROM invoices i
LEFT JOIN clients c ON c.id = i.client_id;
"""


_LIST_VIEWS: tuple[tuple[str, str], ...] = (
    ("v_enquiries_list", _V_ENQUIRIES_LIST),
    ("v_quotations_list", _V_QUOTATIONS_LIST),
    ("v_invoices_list", _V_INVOICES_LIST),
)


_V_QUOTATIONS = """
CREATE OR REPLACE VIEW v_quotations AS
SELECT
    q.id,
    q.created_at,
    q.updated_at,
    jsonb_build_object(
        'id', q.id,
        'quoteId', q.quote_id,
        'clientId', q.client_id,
        'enquiryId', q.enquiry_id,
        'status', q.status_code,
        'currency', q.currency_code,
        'discount', q.discount,
        'subtotal', q.subtotal,
        'taxTotal', q.tax_total,
        'total', q.total,
        'finalAmount', q.final_amount,
        'clientResponseToken', q.client_response_token,
        'clientRespondedAt', CASE WHEN q.client_responded_at IS NULL THEN NULL
            ELSE to_char(q.client_responded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') END,
        'clientResponseAction', q.client_response_action,
        'createdAt', to_char(q.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(q.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', qi.id,
                'name', qi.name,
                'quantity', qi.quantity,
                'price', qi.price,
                'taxPercent', qi.tax_percent
            ) ORDER BY qi.position)
            FROM quotation_items qi WHERE qi.quotation_id = q.id
        ), '[]'::jsonb)
    ) AS data
FROM quotations q;
"""


_V_INVOICES = """
CREATE OR REPLACE VIEW v_invoices AS
SELECT
    i.id,
    i.created_at,
    i.updated_at,
    jsonb_build_object(
        'id', i.id,
        'invoiceId', i.invoice_id,
        'clientId', i.client_id,
        'quoteId', i.quote_id_text,
        'billingAddress', i.billing_address,
        'totalAmount', i.total_amount,
        'paidAmount', i.paid_amount,
        'dueAmount', i.due_amount,
        'paymentStatus', i.payment_status_code,
        'paymentMethod', i.payment_method,
        'currency', i.currency_code,
        'dueDate', i.due_date,
        'createdAt', to_char(i.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(i.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'items', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', ii.id,
                'name', ii.name,
                'quantity', ii.quantity,
                'price', ii.price,
                'taxPercent', ii.tax_percent
            ) ORDER BY ii.position)
            FROM invoice_items ii WHERE ii.invoice_id = i.id
        ), '[]'::jsonb)
    ) AS data
FROM invoices i;
"""


_V_EMAIL_TEMPLATES = """
CREATE OR REPLACE VIEW v_email_templates AS
SELECT
    t.id,
    t.created_at,
    t.updated_at,
    jsonb_build_object(
        'id', t.id,
        'name', t.name,
        'category', t.category_code,
        'subjectTemplate', t.subject_template,
        'bodyHtmlTemplate', t.body_html_template,
        'isDefault', t.is_default,
        'branding', jsonb_strip_nulls(jsonb_build_object(
            'companyName', t.branding_company_name,
            'accentColor', t.branding_accent_color,
            'logoUrl', t.branding_logo_url,
            'logoAlt', t.branding_logo_alt,
            'logoMaxWidthPx', t.branding_logo_max_width_px,
            'headerTagline', t.branding_header_tagline,
            'footerNote', t.branding_footer_note
        )),
        'createdAt', to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(t.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    ) AS data
FROM email_templates t;
"""


_VIEWS: tuple[tuple[str, str], ...] = (
    ("v_clients", _V_CLIENTS),
    ("v_enquiries", _V_ENQUIRIES),
    ("v_quotations", _V_QUOTATIONS),
    ("v_invoices", _V_INVOICES),
    ("v_email_templates", _V_EMAIL_TEMPLATES),
)


def create_list_views(conn: Connection) -> None:
    """Idempotently (re)create slim list read views."""
    for _name, sql in _LIST_VIEWS:
        conn.execute(text(sql))


def create_views(conn: Connection) -> None:
    """Idempotently (re)create the JSON-shaped read views."""
    create_list_views(conn)
    for _name, sql in _VIEWS:
        conn.execute(text(sql))


def drop_views(conn: Connection) -> None:
    for name, _ in reversed(_VIEWS):
        conn.execute(text(f"DROP VIEW IF EXISTS {name}"))
    for name, _ in reversed(_LIST_VIEWS):
        conn.execute(text(f"DROP VIEW IF EXISTS {name}"))


def bootstrap(engine: Engine) -> None:
    """One-shot bootstrap — seed lookups + (re)create views."""
    try:
        with engine.begin() as conn:
            seed_lookup_tables(conn)
            seed_shipment_tracking_lookups(conn)
            create_views(conn)
    except Exception:
        _log.exception("bootstrap_db.bootstrap failed")
        raise
