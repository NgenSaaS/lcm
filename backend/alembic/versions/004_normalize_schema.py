"""normalize CRM schema — JSONB blobs replaced by relational tables + views

Revision ID: 004_normalize
Revises: 003_enquiry_freight_json
Create Date: 2026-04-27

Replaces the original ``data jsonb`` storage for ``clients``, ``enquiries``,
``quotations``, ``invoices``, ``email_templates`` and the catch-all
``app_settings`` with fully normalized relational tables (parents + child
tables) plus lookup tables (``lk_*``) for canonical enums. Read-side
compatibility is provided by SQL views (``v_clients`` etc.) that reconstruct
the legacy JSON shape via ``jsonb_build_object`` / ``jsonb_agg``.

This migration drops the existing JSONB tables — any data not yet ported should
be exported beforehand. The supplied ``seed_demo_data`` script repopulates the
canonical demo rows against the new schema.
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op

revision: str = "004_normalize"
down_revision: Union[str, None] = "003_enquiry_freight_json"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


# ---------------------------------------------------------------------------
# DDL
# ---------------------------------------------------------------------------

_DROP_LEGACY = """
DROP TABLE IF EXISTS email_templates CASCADE;
DROP TABLE IF EXISTS app_settings CASCADE;
DROP TABLE IF EXISTS invoices CASCADE;
DROP TABLE IF EXISTS quotations CASCADE;
DROP TABLE IF EXISTS enquiries CASCADE;
DROP TABLE IF EXISTS clients CASCADE;
"""

_CREATE_LOOKUPS = """
CREATE TABLE lk_service_type (code VARCHAR(64) PRIMARY KEY, label VARCHAR(255) NOT NULL, sort_order INT NOT NULL DEFAULT 0);
CREATE TABLE lk_shipment_type (code VARCHAR(64) PRIMARY KEY, label VARCHAR(255) NOT NULL, sort_order INT NOT NULL DEFAULT 0);
CREATE TABLE lk_customer_type (code VARCHAR(64) PRIMARY KEY, label VARCHAR(255) NOT NULL, sort_order INT NOT NULL DEFAULT 0);
CREATE TABLE lk_pickup_delivery_type (code VARCHAR(64) PRIMARY KEY, label VARCHAR(255) NOT NULL, sort_order INT NOT NULL DEFAULT 0);
CREATE TABLE lk_cargo_category (code VARCHAR(64) PRIMARY KEY, label VARCHAR(255) NOT NULL, sort_order INT NOT NULL DEFAULT 0);
CREATE TABLE lk_packaging_type (code VARCHAR(64) PRIMARY KEY, label VARCHAR(255) NOT NULL, sort_order INT NOT NULL DEFAULT 0);
CREATE TABLE lk_enquiry_status (code VARCHAR(64) PRIMARY KEY, label VARCHAR(255) NOT NULL, sort_order INT NOT NULL DEFAULT 0);
CREATE TABLE lk_quotation_status (code VARCHAR(64) PRIMARY KEY, label VARCHAR(255) NOT NULL, sort_order INT NOT NULL DEFAULT 0);
CREATE TABLE lk_invoice_payment_status (code VARCHAR(64) PRIMARY KEY, label VARCHAR(255) NOT NULL, sort_order INT NOT NULL DEFAULT 0);
CREATE TABLE lk_priority (code VARCHAR(64) PRIMARY KEY, label VARCHAR(255) NOT NULL, sort_order INT NOT NULL DEFAULT 0);
CREATE TABLE lk_enquiry_source (code VARCHAR(64) PRIMARY KEY, label VARCHAR(255) NOT NULL, sort_order INT NOT NULL DEFAULT 0);
CREATE TABLE lk_incoterm (code VARCHAR(64) PRIMARY KEY, label VARCHAR(255) NOT NULL, sort_order INT NOT NULL DEFAULT 0);
CREATE TABLE lk_sea_container_type (code VARCHAR(64) PRIMARY KEY, label VARCHAR(255) NOT NULL, sort_order INT NOT NULL DEFAULT 0);
CREATE TABLE lk_currency (code VARCHAR(64) PRIMARY KEY, label VARCHAR(255) NOT NULL, sort_order INT NOT NULL DEFAULT 0);
CREATE TABLE lk_country (code VARCHAR(64) PRIMARY KEY, label VARCHAR(255) NOT NULL, sort_order INT NOT NULL DEFAULT 0);
CREATE TABLE lk_payment_collect_mode (code VARCHAR(64) PRIMARY KEY, label VARCHAR(255) NOT NULL, sort_order INT NOT NULL DEFAULT 0);
CREATE TABLE lk_air_awb_type (code VARCHAR(64) PRIMARY KEY, label VARCHAR(255) NOT NULL, sort_order INT NOT NULL DEFAULT 0);
CREATE TABLE lk_email_template_category (code VARCHAR(64) PRIMARY KEY, label VARCHAR(255) NOT NULL, sort_order INT NOT NULL DEFAULT 0);
CREATE TABLE lk_user_role (code VARCHAR(64) PRIMARY KEY, label VARCHAR(255) NOT NULL, sort_order INT NOT NULL DEFAULT 0);
CREATE TABLE lk_mode_type (
    code VARCHAR(64) PRIMARY KEY,
    label VARCHAR(255) NOT NULL,
    service_type_code VARCHAR(64) REFERENCES lk_service_type(code) ON DELETE RESTRICT,
    sort_order INT NOT NULL DEFAULT 0
);
"""

_CREATE_CORE = """
CREATE TABLE clients (
    id              VARCHAR(64) PRIMARY KEY,
    client_name     TEXT NOT NULL,
    company_name    TEXT,
    logo_url        TEXT,
    logo_alt        TEXT,
    email           TEXT NOT NULL,
    phone           TEXT NOT NULL,
    alternate_phone TEXT,
    address         TEXT,
    city            TEXT,
    state           TEXT,
    country_code    VARCHAR(64) REFERENCES lk_country(code) ON DELETE RESTRICT,
    gst_tax_id      TEXT,
    iec_code        VARCHAR(32),
    industry        TEXT,
    contact_person_name  TEXT,
    contact_person_role  TEXT,
    contact_person_email TEXT,
    notes           TEXT,
    status          VARCHAR(16) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Inactive')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_clients_country ON clients(country_code);

CREATE TABLE enquiries (
    id                          VARCHAR(64) PRIMARY KEY,
    enquiry_id                  TEXT,
    inquiry_date                DATE,
    enquiry_template            TEXT,
    service_type_code           VARCHAR(64) REFERENCES lk_service_type(code) ON DELETE RESTRICT,
    shipment_type_code          VARCHAR(64) REFERENCES lk_shipment_type(code) ON DELETE RESTRICT,
    mode_type_code              VARCHAR(64) REFERENCES lk_mode_type(code) ON DELETE RESTRICT,
    incoterm_code               VARCHAR(64) REFERENCES lk_incoterm(code) ON DELETE RESTRICT,
    priority_code               VARCHAR(64) REFERENCES lk_priority(code) ON DELETE RESTRICT,
    status_code                 VARCHAR(64) REFERENCES lk_enquiry_status(code) ON DELETE RESTRICT,
    enquiry_source_code         VARCHAR(64) REFERENCES lk_enquiry_source(code) ON DELETE RESTRICT,
    sales_channel               TEXT,
    client_id                   VARCHAR(64) REFERENCES clients(id) ON DELETE RESTRICT,
    customer_company_name       TEXT,
    contact_person              TEXT,
    contact_email               TEXT,
    contact_phone               TEXT,
    gst_tax_id                  TEXT,
    customer_type_code          VARCHAR(64) REFERENCES lk_customer_type(code) ON DELETE RESTRICT,
    origin_country_code         VARCHAR(64) REFERENCES lk_country(code) ON DELETE RESTRICT,
    origin_state                TEXT,
    origin_city                 TEXT,
    origin_port_code            TEXT,
    pickup_address              TEXT,
    pickup_type_code            VARCHAR(64) REFERENCES lk_pickup_delivery_type(code) ON DELETE RESTRICT,
    dest_country_code           VARCHAR(64) REFERENCES lk_country(code) ON DELETE RESTRICT,
    dest_state                  TEXT,
    dest_city                   TEXT,
    dest_port_code              TEXT,
    delivery_address            TEXT,
    delivery_type_code          VARCHAR(64) REFERENCES lk_pickup_delivery_type(code) ON DELETE RESTRICT,
    commodity_description       TEXT,
    hs_code                     TEXT,
    cargo_category_code         VARCHAR(64) REFERENCES lk_cargo_category(code) ON DELETE RESTRICT,
    packaging_type_code         VARCHAR(64) REFERENCES lk_packaging_type(code) ON DELETE RESTRICT,
    num_packages                INT,
    dim_length_cm               NUMERIC(14,3),
    dim_width_cm                NUMERIC(14,3),
    dim_height_cm               NUMERIC(14,3),
    gross_weight_kg             NUMERIC(14,3),
    gross_weight_tons           NUMERIC(14,3),
    net_weight_kg               NUMERIC(14,3),
    weight_per_package_kg       NUMERIC(14,3),
    volume_cbm                  NUMERIC(14,3),
    dimensions_description      TEXT,
    cargo_readiness             TEXT,
    enquiry_remarks             TEXT,
    required_schedule           TEXT,
    dangerous_goods             BOOLEAN NOT NULL DEFAULT FALSE,
    un_number                   TEXT,
    imo_class                   TEXT,
    temp_control_required       BOOLEAN NOT NULL DEFAULT FALSE,
    temp_range                  TEXT,
    insurance_required          BOOLEAN NOT NULL DEFAULT FALSE,
    customs_clearance_origin    BOOLEAN NOT NULL DEFAULT FALSE,
    customs_clearance_destination BOOLEAN NOT NULL DEFAULT FALSE,
    special_handling            TEXT,
    air_chargeable_weight_kg    NUMERIC(14,3),
    air_iata_code               TEXT,
    air_preferred_airline       TEXT,
    air_transit_time_req        TEXT,
    air_awb_type_code           VARCHAR(64) REFERENCES lk_air_awb_type(code) ON DELETE RESTRICT,
    sea_container_type_code     VARCHAR(64) REFERENCES lk_sea_container_type(code) ON DELETE RESTRICT,
    sea_container_count         INT,
    sea_load_type               TEXT,
    sea_shipping_line_preference TEXT,
    sea_free_days_required      TEXT,
    sea_port_cutoff_date        TEXT,
    road_vehicle_type           TEXT,
    road_load_type              TEXT,
    road_route_preference       TEXT,
    road_transit_days           INT,
    road_toll_permit_notes      TEXT,
    ready_date                  TEXT,
    pickup_date                 TEXT,
    expected_delivery_date      TEXT,
    deadline_sla                TEXT,
    target_budget               NUMERIC(14,2),
    currency_code               VARCHAR(64) REFERENCES lk_currency(code) ON DELETE RESTRICT,
    payment_terms               TEXT,
    payment_collect_mode_code   VARCHAR(64) REFERENCES lk_payment_collect_mode(code) ON DELETE RESTRICT,
    attach_has_invoice          BOOLEAN NOT NULL DEFAULT FALSE,
    attach_has_packing_list     BOOLEAN NOT NULL DEFAULT FALSE,
    attach_has_msds             BOOLEAN NOT NULL DEFAULT FALSE,
    attach_other_notes          TEXT,
    sales_person_assigned       TEXT,
    assigned_sales_user_id      VARCHAR(64) REFERENCES users(id) ON DELETE SET NULL,
    branch_location             TEXT,
    internal_notes              TEXT,
    follow_up_date              TEXT,
    enquiry_received_at         TIMESTAMPTZ,
    quote_sent_at               TIMESTAMPTZ,
    linked_quotation_id         TEXT,
    linked_booking_id           TEXT,
    linked_shipment_id          TEXT,
    linked_invoice_id           TEXT,
    assigned_to                 TEXT,
    route_pol_text              TEXT,
    route_pod_text              TEXT,
    enquiry_valid_until         TEXT,
    declared_value_usd          NUMERIC(14,2),
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_enquiries_client_id ON enquiries(client_id);
CREATE INDEX ix_enquiries_status ON enquiries(status_code);
CREATE INDEX ix_enquiries_service ON enquiries(service_type_code);
CREATE INDEX ix_enquiries_shipment ON enquiries(shipment_type_code);
CREATE INDEX ix_enquiries_assigned_sales ON enquiries(assigned_sales_user_id);

CREATE TABLE enquiry_cargo_lines (
    id                  VARCHAR(64) PRIMARY KEY,
    enquiry_id          VARCHAR(64) NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
    position            INT NOT NULL DEFAULT 0,
    description         TEXT,
    packaging_type_code VARCHAR(64) REFERENCES lk_packaging_type(code) ON DELETE RESTRICT,
    quantity            NUMERIC(14,3),
    gross_weight_kg     NUMERIC(14,3),
    volume_cbm          NUMERIC(14,3),
    dimensions_cm       TEXT
);
CREATE INDEX ix_enquiry_cargo_lines_enquiry ON enquiry_cargo_lines(enquiry_id);

CREATE TABLE enquiry_line_items (
    id          VARCHAR(64) PRIMARY KEY,
    enquiry_id  VARCHAR(64) NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
    position    INT NOT NULL DEFAULT 0,
    description TEXT NOT NULL,
    quantity    INT NOT NULL DEFAULT 1
);
CREATE INDEX ix_enquiry_line_items_enquiry ON enquiry_line_items(enquiry_id);

CREATE TABLE enquiry_line_item_pricing_users (
    line_item_id VARCHAR(64) NOT NULL REFERENCES enquiry_line_items(id) ON DELETE CASCADE,
    user_id      VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (line_item_id, user_id)
);

CREATE TABLE enquiry_pricing_users (
    enquiry_id VARCHAR(64) NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
    user_id    VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (enquiry_id, user_id)
);

CREATE TABLE enquiry_service_tags (
    enquiry_id VARCHAR(64) NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
    tag        VARCHAR(128) NOT NULL,
    PRIMARY KEY (enquiry_id, tag)
);

CREATE TABLE enquiry_pricing_quotes (
    id            VARCHAR(64) PRIMARY KEY,
    enquiry_id    VARCHAR(64) NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
    line_item_id  VARCHAR(64) NOT NULL REFERENCES enquiry_line_items(id) ON DELETE CASCADE,
    user_id       VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    position      INT NOT NULL DEFAULT 0,
    label         TEXT,
    amount        NUMERIC(14,2) NOT NULL DEFAULT 0,
    currency_code VARCHAR(64) REFERENCES lk_currency(code) ON DELETE RESTRICT
);
CREATE INDEX ix_enq_pq_enquiry ON enquiry_pricing_quotes(enquiry_id);
CREATE INDEX ix_enq_pq_line_item ON enquiry_pricing_quotes(line_item_id);
CREATE INDEX ix_enq_pq_user ON enquiry_pricing_quotes(user_id);

CREATE TABLE quotations (
    id                     VARCHAR(64) PRIMARY KEY,
    quote_id               TEXT,
    client_id              VARCHAR(64) REFERENCES clients(id) ON DELETE RESTRICT,
    enquiry_id             VARCHAR(64) REFERENCES enquiries(id) ON DELETE SET NULL,
    status_code            VARCHAR(64) REFERENCES lk_quotation_status(code) ON DELETE RESTRICT,
    currency_code          VARCHAR(64) REFERENCES lk_currency(code) ON DELETE RESTRICT,
    discount               NUMERIC(14,2) NOT NULL DEFAULT 0,
    subtotal               NUMERIC(14,2),
    tax_total              NUMERIC(14,2),
    total                  NUMERIC(14,2),
    final_amount           NUMERIC(14,2),
    client_response_token  TEXT,
    client_responded_at    TIMESTAMPTZ,
    client_response_action TEXT,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_quotations_client_id ON quotations(client_id);
CREATE INDEX ix_quotations_enquiry_id ON quotations(enquiry_id);
CREATE INDEX ix_quotations_status ON quotations(status_code);

CREATE TABLE quotation_items (
    id           VARCHAR(64) PRIMARY KEY,
    quotation_id VARCHAR(64) NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
    position     INT NOT NULL DEFAULT 0,
    name         TEXT NOT NULL,
    quantity     NUMERIC(14,3) NOT NULL DEFAULT 1,
    price        NUMERIC(14,2) NOT NULL DEFAULT 0,
    tax_percent  NUMERIC(7,3) NOT NULL DEFAULT 0
);
CREATE INDEX ix_quotation_items_quotation ON quotation_items(quotation_id);

CREATE TABLE invoices (
    id                  VARCHAR(64) PRIMARY KEY,
    invoice_id          TEXT,
    client_id           VARCHAR(64) REFERENCES clients(id) ON DELETE RESTRICT,
    quote_id_text       TEXT,
    billing_address     TEXT,
    total_amount        NUMERIC(14,2),
    paid_amount         NUMERIC(14,2) NOT NULL DEFAULT 0,
    due_amount          NUMERIC(14,2) NOT NULL DEFAULT 0,
    payment_status_code VARCHAR(64) REFERENCES lk_invoice_payment_status(code) ON DELETE RESTRICT,
    payment_method      TEXT,
    currency_code       VARCHAR(64) REFERENCES lk_currency(code) ON DELETE RESTRICT,
    due_date            TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_invoices_client_id ON invoices(client_id);

CREATE TABLE invoice_items (
    id          VARCHAR(64) PRIMARY KEY,
    invoice_id  VARCHAR(64) NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    position    INT NOT NULL DEFAULT 0,
    name        TEXT NOT NULL,
    quantity    NUMERIC(14,3) NOT NULL DEFAULT 1,
    price       NUMERIC(14,2) NOT NULL DEFAULT 0,
    tax_percent NUMERIC(7,3) NOT NULL DEFAULT 0
);
CREATE INDEX ix_invoice_items_invoice ON invoice_items(invoice_id);

CREATE TABLE email_templates (
    id                          VARCHAR(64) PRIMARY KEY,
    name                        TEXT NOT NULL DEFAULT '',
    category_code               VARCHAR(64) REFERENCES lk_email_template_category(code) ON DELETE RESTRICT,
    subject_template            TEXT,
    body_html_template          TEXT,
    is_default                  BOOLEAN NOT NULL DEFAULT FALSE,
    branding_company_name       TEXT,
    branding_accent_color       TEXT,
    branding_logo_url           TEXT,
    branding_logo_alt           TEXT,
    branding_logo_max_width_px  INT,
    branding_header_tagline     TEXT,
    branding_footer_note        TEXT,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE brevo_settings (
    id                INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    sender_email      TEXT,
    sender_name       TEXT,
    reply_to_email    TEXT,
    organization_name TEXT,
    api_key           TEXT,
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ui_settings (
    id                  INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    sidebar_collapsed   BOOLEAN,
    dashboard_show_kpis BOOLEAN,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE demo_seed_marker (
    id                  INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    sample_data_version TEXT,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
"""

# users.role originally NOT NULL VARCHAR(32). Convert into FK on lk_user_role.
_USERS_ROLE_FK = """
ALTER TABLE users ALTER COLUMN role TYPE VARCHAR(64);
ALTER TABLE users
    ADD CONSTRAINT users_role_fk
    FOREIGN KEY (role) REFERENCES lk_user_role(code) ON DELETE RESTRICT
    DEFERRABLE INITIALLY IMMEDIATE;
"""


def upgrade() -> None:
    op.execute(_DROP_LEGACY)
    op.execute(_CREATE_LOOKUPS)

    # Seed lookup data first so subsequent FK constraints can reference codes.
    from app.bootstrap_db import create_views, seed_lookup_tables

    bind = op.get_bind()
    seed_lookup_tables(bind)

    op.execute(_CREATE_CORE)
    op.execute(_USERS_ROLE_FK)
    create_views(bind)


def downgrade() -> None:
    """Best-effort downgrade — drop normalized objects and reinstate JSONB stubs."""
    from app.bootstrap_db import drop_views

    bind = op.get_bind()
    drop_views(bind)

    op.execute(
        """
        ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_fk;
        ALTER TABLE users ALTER COLUMN role TYPE VARCHAR(32);
        """
    )

    op.execute(
        """
        DROP TABLE IF EXISTS invoice_items CASCADE;
        DROP TABLE IF EXISTS invoices CASCADE;
        DROP TABLE IF EXISTS quotation_items CASCADE;
        DROP TABLE IF EXISTS quotations CASCADE;
        DROP TABLE IF EXISTS enquiry_pricing_quotes CASCADE;
        DROP TABLE IF EXISTS enquiry_service_tags CASCADE;
        DROP TABLE IF EXISTS enquiry_pricing_users CASCADE;
        DROP TABLE IF EXISTS enquiry_line_item_pricing_users CASCADE;
        DROP TABLE IF EXISTS enquiry_line_items CASCADE;
        DROP TABLE IF EXISTS enquiry_cargo_lines CASCADE;
        DROP TABLE IF EXISTS enquiries CASCADE;
        DROP TABLE IF EXISTS clients CASCADE;
        DROP TABLE IF EXISTS email_templates CASCADE;
        DROP TABLE IF EXISTS demo_seed_marker CASCADE;
        DROP TABLE IF EXISTS ui_settings CASCADE;
        DROP TABLE IF EXISTS brevo_settings CASCADE;
        DROP TABLE IF EXISTS lk_mode_type CASCADE;
        DROP TABLE IF EXISTS lk_user_role CASCADE;
        DROP TABLE IF EXISTS lk_email_template_category CASCADE;
        DROP TABLE IF EXISTS lk_air_awb_type CASCADE;
        DROP TABLE IF EXISTS lk_payment_collect_mode CASCADE;
        DROP TABLE IF EXISTS lk_country CASCADE;
        DROP TABLE IF EXISTS lk_currency CASCADE;
        DROP TABLE IF EXISTS lk_sea_container_type CASCADE;
        DROP TABLE IF EXISTS lk_incoterm CASCADE;
        DROP TABLE IF EXISTS lk_enquiry_source CASCADE;
        DROP TABLE IF EXISTS lk_priority CASCADE;
        DROP TABLE IF EXISTS lk_invoice_payment_status CASCADE;
        DROP TABLE IF EXISTS lk_quotation_status CASCADE;
        DROP TABLE IF EXISTS lk_enquiry_status CASCADE;
        DROP TABLE IF EXISTS lk_packaging_type CASCADE;
        DROP TABLE IF EXISTS lk_cargo_category CASCADE;
        DROP TABLE IF EXISTS lk_pickup_delivery_type CASCADE;
        DROP TABLE IF EXISTS lk_customer_type CASCADE;
        DROP TABLE IF EXISTS lk_shipment_type CASCADE;
        DROP TABLE IF EXISTS lk_service_type CASCADE;
        """
    )

    # Recreate the legacy JSONB tables so a subsequent ``downgrade -1`` lands
    # back on the 003 schema. Data is not restored.
    op.execute(
        """
        CREATE TABLE clients (
            id VARCHAR(64) PRIMARY KEY,
            data JSONB NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE enquiries (
            id VARCHAR(64) PRIMARY KEY,
            data JSONB NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE quotations (
            id VARCHAR(64) PRIMARY KEY,
            data JSONB NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE invoices (
            id VARCHAR(64) PRIMARY KEY,
            data JSONB NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE app_settings (
            key VARCHAR(64) PRIMARY KEY,
            data JSONB NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE email_templates (
            id VARCHAR(64) PRIMARY KEY,
            data JSONB NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        """
    )
