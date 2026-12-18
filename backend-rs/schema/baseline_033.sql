-- Baseline CRM schema from live Alembic upgrade head + pg_dump (Docker).
-- Alembic head at generation: 035_contact_inquiries (freeze family baseline_033.sql).
-- Applied by: lcm-migrate bootstrap — only when public.users is missing.
-- Includes lk_* seed rows required by FKs. Additive DDL: backend-rs/migrations/.
-- Regenerate: restore backend/ from tag archive/python-backend, then Docker alembic +
--   pg_dump; see backend-rs/scripts/assemble_baseline_sql.py

BEGIN;

--
--

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: accounting_remote_ids; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.accounting_remote_ids (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    provider character varying(32) NOT NULL,
    entity_type character varying(32) NOT NULL,
    local_id character varying(64) NOT NULL,
    remote_id character varying(128) NOT NULL,
    remote_meta jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.accounting_remote_ids FORCE ROW LEVEL SECURITY;

--
-- Name: accounting_sync_outbox; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.accounting_sync_outbox (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    event character varying(64) NOT NULL,
    entity_type character varying(32) NOT NULL,
    entity_id character varying(64) NOT NULL,
    idempotency_key character varying(191) NOT NULL,
    payload_json jsonb,
    status character varying(32) DEFAULT 'pending'::character varying NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    last_error text,
    next_retry_at timestamp with time zone,
    provider character varying(32),
    remote_id character varying(128),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.accounting_sync_outbox FORCE ROW LEVEL SECURITY;

--
-- Name: accounting_sync_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.accounting_sync_settings (
    tenant_id character varying(64) NOT NULL,
    provider character varying(32) DEFAULT 'none'::character varying NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    sync_mode character varying(32) DEFAULT 'on_paid'::character varying NOT NULL,
    realm_id character varying(128),
    org_id character varying(128),
    data_center character varying(16),
    access_token_encrypted text,
    refresh_token_encrypted text,
    account_mappings jsonb,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    last_sync_at timestamp with time zone,
    last_sync_status character varying(32),
    last_sync_error text,
    block_synced_edits boolean DEFAULT true NOT NULL
);

ALTER TABLE ONLY public.accounting_sync_settings FORCE ROW LEVEL SECURITY;

--
-- Name: analytics_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.analytics_events (
    id character varying(64) NOT NULL,
    tenant_id character varying(64),
    event character varying(128) NOT NULL,
    user_id character varying(64),
    properties jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.analytics_events FORCE ROW LEVEL SECURITY;

--
-- Name: api_keys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.api_keys (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    name character varying(128) NOT NULL,
    key_prefix character varying(16) NOT NULL,
    key_hash character varying(128) NOT NULL,
    scopes jsonb DEFAULT '[]'::jsonb NOT NULL,
    expires_at timestamp with time zone,
    last_used_at timestamp with time zone,
    created_by_user_id character varying(64),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone
);

ALTER TABLE ONLY public.api_keys FORCE ROW LEVEL SECURITY;

--
-- Name: appearance_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.appearance_settings (
    tenant_id character varying(64) NOT NULL,
    theme_id character varying(64) DEFAULT 'freightDesk'::character varying NOT NULL,
    color_mode character varying(16) DEFAULT 'light'::character varying NOT NULL,
    font_pair_id character varying(64),
    density character varying(32) DEFAULT 'comfortable'::character varying NOT NULL,
    animation_speed character varying(16) DEFAULT 'normal'::character varying NOT NULL,
    primary_override character varying(32),
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: audit_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_events (
    id character varying(64) NOT NULL,
    tenant_id character varying(64),
    actor_user_id character varying(64),
    action character varying(128) NOT NULL,
    resource_type character varying(64),
    resource_id character varying(64),
    ip character varying(64),
    request_id character varying(64),
    metadata jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.audit_events FORCE ROW LEVEL SECURITY;

--
-- Name: audit_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_requests (
    id character varying(64) NOT NULL,
    company_name text NOT NULL,
    contact_name character varying(255) NOT NULL,
    contact_email character varying(320) NOT NULL,
    nda_accepted boolean DEFAULT false NOT NULL,
    rfp_deadline character varying(64),
    scope_note text,
    status character varying(32) DEFAULT 'pending'::character varying NOT NULL,
    tenant_id character varying(64),
    reject_reason text,
    reviewed_at timestamp with time zone,
    reviewed_by character varying(64),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: brevo_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.brevo_settings (
    sender_email text,
    sender_name text,
    reply_to_email text,
    organization_name text,
    api_key text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    tenant_id character varying(64) NOT NULL
);

ALTER TABLE ONLY public.brevo_settings FORCE ROW LEVEL SECURITY;

--
-- Name: bulk_import_jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bulk_import_jobs (
    id character varying(64) NOT NULL,
    entity_type character varying(32) NOT NULL,
    status character varying(32) DEFAULT 'queued'::character varying NOT NULL,
    file_name text NOT NULL,
    source_file_path text NOT NULL,
    rejection_file_path text,
    total_rows integer DEFAULT 0 NOT NULL,
    processed_rows integer DEFAULT 0 NOT NULL,
    success_count integer DEFAULT 0 NOT NULL,
    rejected_count integer DEFAULT 0 NOT NULL,
    created_by_user_id character varying(64),
    error_message text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    started_at timestamp with time zone,
    completed_at timestamp with time zone,
    cancel_requested boolean DEFAULT false NOT NULL,
    tenant_id character varying(64) NOT NULL
);

ALTER TABLE ONLY public.bulk_import_jobs FORCE ROW LEVEL SECURITY;

--
-- Name: carrier_tracking_subscriptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.carrier_tracking_subscriptions (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    shipment_id character varying(64) NOT NULL,
    provider character varying(32) NOT NULL,
    external_ref character varying(128) NOT NULL,
    container_id character varying(32),
    bill_of_lading character varying(64),
    awb_number character varying(32),
    status character varying(32) DEFAULT 'active'::character varying NOT NULL,
    last_event_at timestamp with time zone,
    last_payload jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: clients; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.clients (
    id character varying(64) NOT NULL,
    client_name text NOT NULL,
    company_name text,
    logo_url text,
    logo_alt text,
    email text NOT NULL,
    phone text NOT NULL,
    alternate_phone text,
    address text,
    city text,
    state text,
    country_code character varying(64),
    gst_tax_id text,
    iec_code character varying(32),
    industry text,
    contact_person_name text,
    contact_person_role text,
    contact_person_email text,
    notes text,
    status character varying(16) DEFAULT 'Active'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    tenant_id character varying(64) NOT NULL,
    CONSTRAINT clients_status_check CHECK (((status)::text = ANY ((ARRAY['Active'::character varying, 'Inactive'::character varying])::text[])))
);

ALTER TABLE ONLY public.clients FORCE ROW LEVEL SECURITY;

--
-- Name: contact_inquiries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contact_inquiries (
    id character varying(64) NOT NULL,
    company_name character varying(255) NOT NULL,
    contact_name character varying(255) NOT NULL,
    contact_email character varying(320) NOT NULL,
    phone character varying(64),
    message text NOT NULL,
    status character varying(32) DEFAULT 'pending'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_at timestamp with time zone
);

--
-- Name: crm_branding_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.crm_branding_settings (
    company_logo_url text,
    document_header text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    application_name text,
    application_logo_url text,
    favicon_url text,
    tenant_id character varying(64) NOT NULL
);

ALTER TABLE ONLY public.crm_branding_settings FORCE ROW LEVEL SECURITY;

--
-- Name: customs_jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.customs_jobs (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    enquiry_id character varying(64),
    shipment_id character varying(64),
    client_id character varying(64),
    direction character varying(16) DEFAULT 'import'::character varying NOT NULL,
    status character varying(32) DEFAULT 'draft'::character varying NOT NULL,
    provider character varying(32) DEFAULT 'manual'::character varying NOT NULL,
    partner_job_id character varying(128),
    bill_of_entry_no character varying(64),
    shipping_bill_no character varying(64),
    icegate_ref character varying(128),
    cha_name text,
    iec_code character varying(32),
    payload_snapshot jsonb,
    doc_checklist jsonb,
    status_history jsonb,
    notes text,
    created_by character varying(64),
    handed_off_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.customs_jobs FORCE ROW LEVEL SECURITY;

--
-- Name: customs_partner_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.customs_partner_settings (
    tenant_id character varying(64) NOT NULL,
    provider character varying(32) DEFAULT 'manual'::character varying NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    handoff_url text,
    portal_url_template text,
    webhook_secret_encrypted text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.customs_partner_settings FORCE ROW LEVEL SECURITY;

--
-- Name: demo_seed_marker; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.demo_seed_marker (
    sample_data_version text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    tenant_id character varying(64) NOT NULL
);

ALTER TABLE ONLY public.demo_seed_marker FORCE ROW LEVEL SECURITY;

--
-- Name: doc_extract_jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.doc_extract_jobs (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    filename character varying(512),
    status character varying(32) DEFAULT 'pending'::character varying NOT NULL,
    result_json jsonb,
    error text,
    created_by character varying(64),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone
);

ALTER TABLE ONLY public.doc_extract_jobs FORCE ROW LEVEL SECURITY;

--
-- Name: email_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_templates (
    id character varying(64) NOT NULL,
    name text DEFAULT ''::text NOT NULL,
    category_code character varying(64),
    subject_template text,
    body_html_template text,
    is_default boolean DEFAULT false NOT NULL,
    branding_company_name text,
    branding_accent_color text,
    branding_logo_url text,
    branding_logo_alt text,
    branding_logo_max_width_px integer,
    branding_header_tagline text,
    branding_footer_note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    tenant_id character varying(64) NOT NULL
);

ALTER TABLE ONLY public.email_templates FORCE ROW LEVEL SECURITY;

--
-- Name: enquiries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.enquiries (
    id character varying(64) NOT NULL,
    enquiry_id text,
    inquiry_date date,
    enquiry_template text,
    service_type_code character varying(64),
    shipment_type_code character varying(64),
    mode_type_code character varying(64),
    incoterm_code character varying(64),
    priority_code character varying(64),
    status_code character varying(64),
    enquiry_source_code character varying(64),
    sales_channel text,
    client_id character varying(64),
    customer_company_name text,
    contact_person text,
    contact_email text,
    contact_phone text,
    gst_tax_id text,
    customer_type_code character varying(64),
    origin_country_code character varying(64),
    origin_state text,
    origin_city text,
    origin_port_code text,
    pickup_address text,
    pickup_type_code character varying(64),
    dest_country_code character varying(64),
    dest_state text,
    dest_city text,
    dest_port_code text,
    delivery_address text,
    delivery_type_code character varying(64),
    commodity_description text,
    hs_code text,
    cargo_category_code character varying(64),
    packaging_type_code character varying(64),
    num_packages integer,
    dim_length_cm numeric(14,3),
    dim_width_cm numeric(14,3),
    dim_height_cm numeric(14,3),
    gross_weight_kg numeric(14,3),
    gross_weight_tons numeric(14,3),
    net_weight_kg numeric(14,3),
    weight_per_package_kg numeric(14,3),
    volume_cbm numeric(14,3),
    dimensions_description text,
    cargo_readiness text,
    enquiry_remarks text,
    required_schedule text,
    dangerous_goods boolean DEFAULT false NOT NULL,
    un_number text,
    imo_class text,
    temp_control_required boolean DEFAULT false NOT NULL,
    temp_range text,
    insurance_required boolean DEFAULT false NOT NULL,
    customs_clearance_origin boolean DEFAULT false NOT NULL,
    customs_clearance_destination boolean DEFAULT false NOT NULL,
    special_handling text,
    air_chargeable_weight_kg numeric(14,3),
    air_iata_code text,
    air_preferred_airline text,
    air_transit_time_req text,
    air_awb_type_code character varying(64),
    sea_container_type_code character varying(64),
    sea_container_count integer,
    sea_load_type text,
    sea_shipping_line_preference text,
    sea_free_days_required text,
    sea_port_cutoff_date text,
    road_vehicle_type text,
    road_load_type text,
    road_route_preference text,
    road_transit_days integer,
    road_toll_permit_notes text,
    ready_date text,
    pickup_date text,
    expected_delivery_date text,
    deadline_sla text,
    target_budget numeric(14,2),
    currency_code character varying(64),
    payment_terms text,
    payment_collect_mode_code character varying(64),
    attach_has_invoice boolean DEFAULT false NOT NULL,
    attach_has_packing_list boolean DEFAULT false NOT NULL,
    attach_has_msds boolean DEFAULT false NOT NULL,
    attach_other_notes text,
    sales_person_assigned text,
    assigned_sales_user_id character varying(64),
    branch_location text,
    internal_notes text,
    follow_up_date text,
    enquiry_received_at timestamp with time zone,
    quote_sent_at timestamp with time zone,
    linked_quotation_id text,
    linked_booking_id text,
    linked_shipment_id text,
    linked_invoice_id text,
    assigned_to text,
    route_pol_text text,
    route_pod_text text,
    enquiry_valid_until text,
    declared_value_usd numeric(14,2),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    tenant_id character varying(64) NOT NULL
);

ALTER TABLE ONLY public.enquiries FORCE ROW LEVEL SECURITY;

--
-- Name: enquiry_cargo_lines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.enquiry_cargo_lines (
    id character varying(64) NOT NULL,
    enquiry_id character varying(64) NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    description text,
    packaging_type_code character varying(64),
    quantity numeric(14,3),
    gross_weight_kg numeric(14,3),
    volume_cbm numeric(14,3),
    dimensions_cm text,
    tenant_id character varying(64) NOT NULL
);

ALTER TABLE ONLY public.enquiry_cargo_lines FORCE ROW LEVEL SECURITY;

--
-- Name: enquiry_drafts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.enquiry_drafts (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    source_message_id character varying(64),
    proposed_json jsonb,
    status character varying(32) DEFAULT 'pending'::character varying NOT NULL,
    reviewed_by_user_id character varying(64),
    enquiry_id character varying(64),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.enquiry_drafts FORCE ROW LEVEL SECURITY;

--
-- Name: enquiry_line_item_pricing_users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.enquiry_line_item_pricing_users (
    line_item_id character varying(64) NOT NULL,
    user_id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL
);

ALTER TABLE ONLY public.enquiry_line_item_pricing_users FORCE ROW LEVEL SECURITY;

--
-- Name: enquiry_line_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.enquiry_line_items (
    id character varying(64) NOT NULL,
    enquiry_id character varying(64) NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    description text NOT NULL,
    quantity integer DEFAULT 1 NOT NULL,
    tenant_id character varying(64) NOT NULL
);

ALTER TABLE ONLY public.enquiry_line_items FORCE ROW LEVEL SECURITY;

--
-- Name: enquiry_pricing_quotes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.enquiry_pricing_quotes (
    id character varying(64) NOT NULL,
    enquiry_id character varying(64) NOT NULL,
    line_item_id character varying(64) NOT NULL,
    user_id character varying(64) NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    label text,
    amount numeric(14,2) DEFAULT 0 NOT NULL,
    currency_code character varying(64),
    tenant_id character varying(64) NOT NULL
);

ALTER TABLE ONLY public.enquiry_pricing_quotes FORCE ROW LEVEL SECURITY;

--
-- Name: enquiry_pricing_users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.enquiry_pricing_users (
    enquiry_id character varying(64) NOT NULL,
    user_id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL
);

ALTER TABLE ONLY public.enquiry_pricing_users FORCE ROW LEVEL SECURITY;

--
-- Name: enquiry_service_tags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.enquiry_service_tags (
    enquiry_id character varying(64) NOT NULL,
    tag character varying(128) NOT NULL,
    tenant_id character varying(64) NOT NULL
);

ALTER TABLE ONLY public.enquiry_service_tags FORCE ROW LEVEL SECURITY;

--
-- Name: external_bookings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.external_bookings (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    provider character varying(32) NOT NULL,
    enquiry_id character varying(64),
    quotation_id character varying(64),
    shipment_id character varying(64),
    external_booking_id character varying(128),
    awb_number character varying(32),
    status character varying(32) DEFAULT 'requested'::character varying NOT NULL,
    requested_by_user_id character varying(64),
    request_json jsonb,
    response_json jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: freight_payment_intents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.freight_payment_intents (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    invoice_id character varying(64) NOT NULL,
    provider character varying(32) DEFAULT 'razorpay'::character varying NOT NULL,
    provider_ref character varying(128),
    amount numeric(14,2) NOT NULL,
    currency character varying(8) DEFAULT 'INR'::character varying NOT NULL,
    status character varying(32) DEFAULT 'created'::character varying NOT NULL,
    payment_url text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    paid_at timestamp with time zone
);

ALTER TABLE ONLY public.freight_payment_intents FORCE ROW LEVEL SECURITY;

--
-- Name: inbound_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inbound_messages (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    message_id character varying(255),
    from_email character varying(255),
    subject character varying(512),
    body_text text,
    mime_path text,
    parse_status character varying(32) DEFAULT 'received'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.inbound_messages FORCE ROW LEVEL SECURITY;

--
-- Name: invites; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invites (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    email character varying(255) NOT NULL,
    role character varying(64) DEFAULT 'admin'::character varying NOT NULL,
    token_hash character varying(128) NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    accepted_at timestamp with time zone,
    created_by_user_id character varying(64),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.invites FORCE ROW LEVEL SECURITY;

--
-- Name: invoice_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoice_items (
    id character varying(64) NOT NULL,
    invoice_id character varying(64) NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    name text NOT NULL,
    quantity numeric(14,3) DEFAULT 1 NOT NULL,
    price numeric(14,2) DEFAULT 0 NOT NULL,
    tax_percent numeric(7,3) DEFAULT 0 NOT NULL,
    tenant_id character varying(64) NOT NULL
);

ALTER TABLE ONLY public.invoice_items FORCE ROW LEVEL SECURITY;

--
-- Name: invoices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoices (
    id character varying(64) NOT NULL,
    invoice_id text,
    client_id character varying(64),
    quote_id_text text,
    billing_address text,
    total_amount numeric(14,2),
    paid_amount numeric(14,2) DEFAULT 0 NOT NULL,
    due_amount numeric(14,2) DEFAULT 0 NOT NULL,
    payment_status_code character varying(64),
    payment_method text,
    currency_code character varying(64),
    due_date text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    tenant_id character varying(64) NOT NULL
);

ALTER TABLE ONLY public.invoices FORCE ROW LEVEL SECURITY;

--
-- Name: lk_air_awb_type; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_air_awb_type (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: lk_cargo_category; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_cargo_category (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: lk_country; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_country (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: lk_currency; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_currency (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: lk_customer_type; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_customer_type (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: lk_email_template_category; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_email_template_category (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: lk_enquiry_source; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_enquiry_source (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: lk_enquiry_status; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_enquiry_status (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: lk_incoterm; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_incoterm (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: lk_invoice_payment_status; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_invoice_payment_status (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: lk_mode_type; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_mode_type (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    service_type_code character varying(64),
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: lk_packaging_type; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_packaging_type (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: lk_payment_collect_mode; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_payment_collect_mode (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: lk_pickup_delivery_type; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_pickup_delivery_type (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: lk_priority; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_priority (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: lk_quotation_status; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_quotation_status (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: lk_sea_container_type; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_sea_container_type (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: lk_service_type; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_service_type (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: lk_shipment_tracking_status; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_shipment_tracking_status (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: lk_shipment_type; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_shipment_type (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: lk_user_role; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lk_user_role (
    code character varying(64) NOT NULL,
    label character varying(255) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: mv_rpt_clients; Type: MATERIALIZED VIEW; Schema: public; Owner: -
--

CREATE MATERIALIZED VIEW public.mv_rpt_clients AS
 SELECT id,
    created_at,
    client_name,
    company_name
   FROM public.clients c
  WITH NO DATA;

--
-- Name: mv_rpt_enquiries; Type: MATERIALIZED VIEW; Schema: public; Owner: -
--

CREATE MATERIALIZED VIEW public.mv_rpt_enquiries AS
 SELECT id,
    created_at,
    status_code,
    client_id,
    assigned_sales_user_id,
    target_budget,
    service_type_code,
    enquiry_template,
    shipment_type_code,
    enquiry_source_code AS source_code,
    sales_channel,
    customer_type_code,
    origin_country_code,
    dest_country_code
   FROM public.enquiries e
  WITH NO DATA;

--
-- Name: mv_rpt_invoices; Type: MATERIALIZED VIEW; Schema: public; Owner: -
--

CREATE MATERIALIZED VIEW public.mv_rpt_invoices AS
 SELECT id,
    created_at,
    due_date,
    client_id,
    quote_id_text AS quote_id,
    total_amount,
    paid_amount,
    due_amount,
    payment_status_code,
    payment_method
   FROM public.invoices i
  WITH NO DATA;

--
-- Name: quotations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quotations (
    id character varying(64) NOT NULL,
    quote_id text,
    client_id character varying(64),
    enquiry_id character varying(64),
    status_code character varying(64),
    currency_code character varying(64),
    discount numeric(14,2) DEFAULT 0 NOT NULL,
    subtotal numeric(14,2),
    tax_total numeric(14,2),
    total numeric(14,2),
    final_amount numeric(14,2),
    client_response_token text,
    client_responded_at timestamp with time zone,
    client_response_action text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    tenant_id character varying(64) NOT NULL
);

ALTER TABLE ONLY public.quotations FORCE ROW LEVEL SECURITY;

--
-- Name: mv_rpt_quotations; Type: MATERIALIZED VIEW; Schema: public; Owner: -
--

CREATE MATERIALIZED VIEW public.mv_rpt_quotations AS
 SELECT id,
    created_at,
    status_code,
    client_id,
    enquiry_id,
    final_amount
   FROM public.quotations q
  WITH NO DATA;

--
-- Name: notification_outbox; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notification_outbox (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    channel character varying(32) NOT NULL,
    template_code character varying(64) NOT NULL,
    to_address character varying(255) NOT NULL,
    payload_json jsonb,
    status character varying(32) DEFAULT 'pending'::character varying NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_at timestamp with time zone
);

ALTER TABLE ONLY public.notification_outbox FORCE ROW LEVEL SECURITY;

--
-- Name: nps_responses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.nps_responses (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    user_id character varying(64) NOT NULL,
    score integer NOT NULL,
    comment text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.nps_responses FORCE ROW LEVEL SECURITY;

--
-- Name: pending_signups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pending_signups (
    id character varying(64) NOT NULL,
    email character varying(320) NOT NULL,
    company_name text NOT NULL,
    slug character varying(63) NOT NULL,
    admin_name character varying(255) DEFAULT ''::character varying NOT NULL,
    token_hash character varying(128) NOT NULL,
    tos_accepted_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.plans (
    code character varying(64) NOT NULL,
    name character varying(128) NOT NULL,
    seat_limit integer DEFAULT 5 NOT NULL,
    features jsonb DEFAULT '{}'::jsonb NOT NULL,
    stripe_price_id character varying(128),
    sort_order integer DEFAULT 0 NOT NULL
);

--
-- Name: privacy_jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.privacy_jobs (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    job_type character varying(32) NOT NULL,
    status character varying(32) DEFAULT 'queued'::character varying NOT NULL,
    requested_by_user_id character varying(64),
    artifact_path text,
    error_message text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone
);

ALTER TABLE ONLY public.privacy_jobs FORCE ROW LEVEL SECURITY;

--
-- Name: provider_usage_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.provider_usage_logs (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    provider character varying(32) NOT NULL,
    operation character varying(64) NOT NULL,
    units integer DEFAULT 1 NOT NULL,
    shipment_id character varying(64),
    enquiry_id character varying(64),
    meta_json jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: quotation_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quotation_items (
    id character varying(64) NOT NULL,
    quotation_id character varying(64) NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    name text NOT NULL,
    quantity numeric(14,3) DEFAULT 1 NOT NULL,
    price numeric(14,2) DEFAULT 0 NOT NULL,
    tax_percent numeric(7,3) DEFAULT 0 NOT NULL,
    tenant_id character varying(64) NOT NULL
);

ALTER TABLE ONLY public.quotation_items FORCE ROW LEVEL SECURITY;

--
-- Name: rate_quote_cache; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.rate_quote_cache (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    provider character varying(32) NOT NULL,
    enquiry_id character varying(64),
    quotation_id character varying(64),
    request_hash character varying(64) NOT NULL,
    request_json jsonb,
    response_json jsonb,
    quotes_count integer DEFAULT 0 NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: shipments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shipments (
    id character varying(64) NOT NULL,
    tracking_public_id character varying(64) NOT NULL,
    client_id character varying(64) NOT NULL,
    invoice_id character varying(64) NOT NULL,
    status_code character varying(64) NOT NULL,
    location_label text,
    latitude numeric(11,7),
    longitude numeric(11,7),
    last_status_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    tenant_id character varying(64) NOT NULL,
    service_type_code character varying(32),
    carrier_code character varying(32),
    tracking_number character varying(128),
    container_id character varying(32),
    bill_of_lading character varying(64),
    awb_number character varying(32),
    vessel_imo character varying(16),
    vessel_mmsi character varying(16),
    vessel_name character varying(128),
    flight_iata character varying(16),
    flight_number character varying(16),
    dep_iata character varying(8),
    arr_iata character varying(8),
    last_lat numeric(11,7),
    last_lon numeric(11,7),
    last_position_at timestamp with time zone,
    vizion_reference_id character varying(128),
    external_provider character varying(32)
);

ALTER TABLE ONLY public.shipments FORCE ROW LEVEL SECURITY;

--
-- Name: stripe_webhook_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stripe_webhook_events (
    id character varying(128) NOT NULL,
    type character varying(128) NOT NULL,
    processed_at timestamp with time zone DEFAULT now() NOT NULL,
    payload_summary text
);

--
-- Name: tenant_identity_providers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tenant_identity_providers (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    issuer character varying(512) NOT NULL,
    client_id character varying(255) NOT NULL,
    client_secret_encrypted text NOT NULL,
    scopes character varying(512) DEFAULT 'openid email profile'::character varying NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.tenant_identity_providers FORCE ROW LEVEL SECURITY;

--
-- Name: tenant_location_overrides; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tenant_location_overrides (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    kind character varying(16) NOT NULL,
    country_code character varying(8) NOT NULL,
    name character varying(255) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: tenant_modules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tenant_modules (
    tenant_id character varying(64) NOT NULL,
    module_code character varying(64) NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by character varying(64)
);

ALTER TABLE ONLY public.tenant_modules FORCE ROW LEVEL SECURITY;

--
-- Name: tenant_onboarding; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tenant_onboarding (
    tenant_id character varying(64) NOT NULL,
    branding_done boolean DEFAULT false NOT NULL,
    users_invited boolean DEFAULT false NOT NULL,
    brevo_sender_done boolean DEFAULT false NOT NULL,
    clients_imported boolean DEFAULT false NOT NULL,
    first_enquiry boolean DEFAULT false NOT NULL,
    first_quote boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.tenant_onboarding FORCE ROW LEVEL SECURITY;

--
-- Name: tenant_subscriptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tenant_subscriptions (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    plan_code character varying(64) NOT NULL,
    status character varying(32) DEFAULT 'trialing'::character varying NOT NULL,
    stripe_customer_id character varying(128),
    stripe_subscription_id character varying(128),
    current_period_end timestamp with time zone,
    trial_ends_at timestamp with time zone,
    grace_until timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.tenant_subscriptions FORCE ROW LEVEL SECURITY;

--
-- Name: tenants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tenants (
    id character varying(64) NOT NULL,
    slug character varying(63) NOT NULL,
    name text NOT NULL,
    status character varying(32) DEFAULT 'active'::character varying NOT NULL,
    plan character varying(64),
    trial_ends_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    custom_domain character varying(255),
    domain_verification_token character varying(128),
    domain_verified_at timestamp with time zone,
    legal_hold boolean DEFAULT false NOT NULL,
    deletion_scheduled_at timestamp with time zone,
    mode character varying(32) DEFAULT 'production'::character varying NOT NULL,
    expires_at timestamp with time zone,
    created_via character varying(32) DEFAULT 'platform'::character varying NOT NULL,
    CONSTRAINT tenants_created_via_chk CHECK (((created_via)::text = ANY ((ARRAY['self_serve'::character varying, 'platform'::character varying, 'convert'::character varying])::text[]))),
    CONSTRAINT tenants_mode_chk CHECK (((mode)::text = ANY ((ARRAY['sandbox'::character varying, 'audit'::character varying, 'production'::character varying])::text[]))),
    CONSTRAINT tenants_status_chk CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'suspended'::character varying, 'provisioning'::character varying])::text[])))
);

--
-- Name: ui_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ui_settings (
    sidebar_collapsed boolean,
    dashboard_show_kpis boolean,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    app_tour_enabled boolean DEFAULT true NOT NULL,
    bulk_import_sync_limit integer DEFAULT 50 NOT NULL,
    quick_enquiry_bot_enabled boolean DEFAULT true NOT NULL,
    bulk_import_max_rows integer DEFAULT 10000 NOT NULL,
    bulk_import_worker_batch_size integer DEFAULT 20 NOT NULL,
    tenant_id character varying(64) NOT NULL,
    strict_compliance_validation boolean DEFAULT false NOT NULL
);

ALTER TABLE ONLY public.ui_settings FORCE ROW LEVEL SECURITY;

--
-- Name: usage_counters; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.usage_counters (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    metric character varying(64) NOT NULL,
    period_key character varying(32) NOT NULL,
    value integer DEFAULT 0 NOT NULL
);

ALTER TABLE ONLY public.usage_counters FORCE ROW LEVEL SECURITY;

--
-- Name: user_mfa_secrets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_mfa_secrets (
    user_id character varying(64) NOT NULL,
    tenant_id character varying(64),
    secret_encrypted text NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    enabled_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.user_mfa_secrets FORCE ROW LEVEL SECURITY;

--
-- Name: user_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_sessions (
    id character varying(64) NOT NULL,
    jti character varying(64) NOT NULL,
    user_id character varying(64) NOT NULL,
    tenant_id character varying(64),
    ip character varying(64),
    user_agent character varying(512),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone
);

ALTER TABLE ONLY public.user_sessions FORCE ROW LEVEL SECURITY;

--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id character varying(64) NOT NULL,
    email character varying(255) NOT NULL,
    name character varying(255) NOT NULL,
    role character varying(64) NOT NULL,
    hashed_password text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    avatar_url character varying(512),
    client_id character varying(64),
    must_change_password boolean DEFAULT false NOT NULL,
    password_changed_at timestamp with time zone,
    is_super_user boolean DEFAULT false NOT NULL,
    tenant_id character varying(64),
    is_platform_admin boolean DEFAULT false NOT NULL
);

ALTER TABLE ONLY public.users FORCE ROW LEVEL SECURITY;

--
-- Name: v_clients; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_clients AS
 SELECT id,
    created_at,
    updated_at,
    jsonb_build_object('id', id, 'clientName', client_name, 'companyName', company_name, 'logoUrl', logo_url, 'logoAlt', logo_alt, 'email', email, 'phone', phone, 'alternatePhone', alternate_phone, 'address', address, 'city', city, 'state', state, 'country', country_code, 'gstTaxId', gst_tax_id, 'iecCode', iec_code, 'industry', industry, 'contactPersonName', contact_person_name, 'contactPersonRole', contact_person_role, 'contactPersonEmail', contact_person_email, 'notes', notes, 'status', status, 'createdAt', to_char((created_at AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'::text), 'updatedAt', to_char((updated_at AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'::text)) AS data
   FROM public.clients c;

--
-- Name: v_email_templates; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_email_templates AS
 SELECT id,
    created_at,
    updated_at,
    jsonb_build_object('id', id, 'name', name, 'category', category_code, 'subjectTemplate', subject_template, 'bodyHtmlTemplate', body_html_template, 'isDefault', is_default, 'branding', jsonb_strip_nulls(jsonb_build_object('companyName', branding_company_name, 'accentColor', branding_accent_color, 'logoUrl', branding_logo_url, 'logoAlt', branding_logo_alt, 'logoMaxWidthPx', branding_logo_max_width_px, 'headerTagline', branding_header_tagline, 'footerNote', branding_footer_note)), 'createdAt', to_char((created_at AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'::text), 'updatedAt', to_char((updated_at AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'::text)) AS data
   FROM public.email_templates t;

--
-- Name: v_enquiries; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_enquiries AS
 SELECT id,
    created_at,
    updated_at,
    (((jsonb_build_object('id', id, 'enquiryId', enquiry_id, 'inquiryDate', to_char((inquiry_date)::timestamp with time zone, 'YYYY-MM-DD'::text), 'enquiryTemplate', enquiry_template, 'serviceType', service_type_code, 'shipmentType', shipment_type_code, 'modeType', mode_type_code, 'incoterms', incoterm_code, 'priority', priority_code, 'status', status_code, 'source', enquiry_source_code, 'salesChannel', sales_channel, 'clientId', client_id, 'customerCompanyName', customer_company_name, 'contactPerson', contact_person, 'contactEmail', contact_email, 'contactPhone', contact_phone, 'gstTaxId', gst_tax_id, 'customerType', customer_type_code, 'originCountry', origin_country_code, 'originState', origin_state, 'originCity', origin_city, 'originPortCode', origin_port_code, 'pickupAddress', pickup_address, 'pickupType', pickup_type_code, 'destCountry', dest_country_code, 'destState', dest_state, 'destCity', dest_city, 'destPortCode', dest_port_code, 'deliveryAddress', delivery_address, 'deliveryType', delivery_type_code, 'commodityDescription', commodity_description, 'description', commodity_description, 'hsCode', hs_code, 'cargoCategory', cargo_category_code, 'packagingType', packaging_type_code, 'numPackages', num_packages, 'dimLengthCm', dim_length_cm, 'dimWidthCm', dim_width_cm, 'dimHeightCm', dim_height_cm, 'grossWeightKg', gross_weight_kg, 'grossWeightTons', gross_weight_tons, 'netWeightKg', net_weight_kg, 'weightPerPackageKg', weight_per_package_kg, 'volumeCbm', volume_cbm) || jsonb_build_object('dimensionsDescription', dimensions_description, 'cargoReadiness', cargo_readiness, 'enquiryRemarks', enquiry_remarks, 'requiredSchedule', required_schedule, 'dangerousGoods',
        CASE
            WHEN dangerous_goods THEN 'yes'::text
            ELSE 'no'::text
        END, 'unNumber', un_number, 'imoClass', imo_class, 'tempControlRequired',
        CASE
            WHEN temp_control_required THEN 'yes'::text
            ELSE 'no'::text
        END, 'tempRange', temp_range, 'insuranceRequired',
        CASE
            WHEN insurance_required THEN 'yes'::text
            ELSE 'no'::text
        END, 'customsClearanceOrigin',
        CASE
            WHEN customs_clearance_origin THEN 'yes'::text
            ELSE 'no'::text
        END, 'customsClearanceDestination',
        CASE
            WHEN customs_clearance_destination THEN 'yes'::text
            ELSE 'no'::text
        END, 'specialHandling', special_handling, 'airChargeableWeightKg', air_chargeable_weight_kg, 'airIataCode', air_iata_code, 'airPreferredAirline', air_preferred_airline, 'airTransitTimeReq', air_transit_time_req, 'airAwbType', air_awb_type_code, 'seaContainerType', sea_container_type_code, 'seaContainerCount', sea_container_count, 'seaLoadType', sea_load_type, 'seaShippingLinePreference', sea_shipping_line_preference, 'seaFreeDaysRequired', sea_free_days_required, 'seaPortCutoffDate', sea_port_cutoff_date, 'roadVehicleType', road_vehicle_type, 'roadLoadType', road_load_type, 'roadRoutePreference', road_route_preference, 'roadTransitDays', road_transit_days, 'roadTollPermitNotes', road_toll_permit_notes, 'readyDate', ready_date, 'pickupDate', pickup_date, 'expectedDeliveryDate', expected_delivery_date, 'deadlineSla', deadline_sla, 'targetBudget', target_budget, 'expectedValue', target_budget)) || jsonb_build_object('currency', currency_code, 'paymentTerms', payment_terms, 'paymentCollectMode', payment_collect_mode_code, 'attachHasInvoice', attach_has_invoice, 'attachHasPackingList', attach_has_packing_list, 'attachHasMsds', attach_has_msds, 'attachOtherNotes', attach_other_notes, 'salesPersonAssigned', sales_person_assigned, 'assignedSalesUserId', assigned_sales_user_id, 'branchLocation', branch_location, 'internalNotes', internal_notes, 'notes', internal_notes, 'followUpDate', follow_up_date, 'enquiryReceivedAt',
        CASE
            WHEN (enquiry_received_at IS NULL) THEN NULL::text
            ELSE to_char((enquiry_received_at AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'::text)
        END, 'quoteSentAt',
        CASE
            WHEN (quote_sent_at IS NULL) THEN NULL::text
            ELSE to_char((quote_sent_at AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'::text)
        END, 'linkedQuotationId', linked_quotation_id, 'linkedBookingId', linked_booking_id, 'linkedShipmentId', linked_shipment_id, 'linkedInvoiceId', linked_invoice_id, 'assignedTo', assigned_to, 'routePolText', route_pol_text, 'routePodText', route_pod_text, 'enquiryValidUntil', enquiry_valid_until, 'declaredValueUsd', declared_value_usd, 'createdAt', to_char((created_at AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'::text), 'updatedAt', to_char((updated_at AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'::text))) || jsonb_build_object('cargoLines', COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', cl.id, 'description', cl.description, 'packagingType', cl.packaging_type_code, 'quantity', cl.quantity, 'grossWeightKg', cl.gross_weight_kg, 'volumeCbm', cl.volume_cbm, 'dimensionsCm', cl.dimensions_cm) ORDER BY cl."position") AS jsonb_agg
           FROM public.enquiry_cargo_lines cl
          WHERE ((cl.enquiry_id)::text = (e.id)::text)), '[]'::jsonb), 'lineItems', COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', li.id, 'description', li.description, 'quantity', li.quantity, 'assignedPricingUserIds', COALESCE(( SELECT jsonb_agg(lp.user_id ORDER BY lp.user_id) AS jsonb_agg
                   FROM public.enquiry_line_item_pricing_users lp
                  WHERE ((lp.line_item_id)::text = (li.id)::text)), '[]'::jsonb)) ORDER BY li."position") AS jsonb_agg
           FROM public.enquiry_line_items li
          WHERE ((li.enquiry_id)::text = (e.id)::text)), '[]'::jsonb), 'assignedPricingUserIds', COALESCE(( SELECT jsonb_agg(epu.user_id ORDER BY epu.user_id) AS jsonb_agg
           FROM public.enquiry_pricing_users epu
          WHERE ((epu.enquiry_id)::text = (e.id)::text)), '[]'::jsonb), 'additionalServiceTags', COALESCE(( SELECT jsonb_agg(enquiry_service_tags.tag ORDER BY enquiry_service_tags.tag) AS jsonb_agg
           FROM public.enquiry_service_tags
          WHERE ((enquiry_service_tags.enquiry_id)::text = (e.id)::text)), '[]'::jsonb), 'pricingByUser', COALESCE(( SELECT jsonb_object_agg(t.user_id, t.by_user) AS jsonb_object_agg
           FROM ( SELECT inner_prices.user_id,
                    jsonb_object_agg(inner_prices.line_item_id, inner_prices.prices) AS by_user
                   FROM ( SELECT epq.user_id,
                            epq.line_item_id,
                            jsonb_agg(jsonb_build_object('id', epq.id, 'label', epq.label, 'amount', epq.amount, 'currency', epq.currency_code) ORDER BY epq."position") AS prices
                           FROM public.enquiry_pricing_quotes epq
                          WHERE ((epq.enquiry_id)::text = (e.id)::text)
                          GROUP BY epq.user_id, epq.line_item_id) inner_prices
                  GROUP BY inner_prices.user_id) t), '{}'::jsonb))) AS data
   FROM public.enquiries e;

--
-- Name: v_enquiries_list; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_enquiries_list AS
 SELECT e.id,
    e.created_at,
    e.updated_at,
    jsonb_build_object('id', e.id, 'enquiryId', e.enquiry_id, 'clientId', e.client_id, 'clientName', COALESCE(NULLIF(TRIM(BOTH FROM c.company_name), ''::text), c.client_name), 'serviceType', e.service_type_code, 'source', e.enquiry_source_code, 'priority', e.priority_code, 'status', e.status_code, 'expectedValue', e.target_budget, 'followUpDate', e.follow_up_date, 'assignedSalesUserId', e.assigned_sales_user_id, 'assignedTo', e.assigned_to, 'createdAt', to_char((e.created_at AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'::text), 'updatedAt', to_char((e.updated_at AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'::text), 'assignedPricingUserIds', COALESCE(( SELECT jsonb_agg(epu.user_id ORDER BY epu.user_id) AS jsonb_agg
           FROM public.enquiry_pricing_users epu
          WHERE ((epu.enquiry_id)::text = (e.id)::text)), '[]'::jsonb)) AS data
   FROM (public.enquiries e
     LEFT JOIN public.clients c ON (((c.id)::text = (e.client_id)::text)));

--
-- Name: v_invoices; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_invoices AS
 SELECT id,
    created_at,
    updated_at,
    jsonb_build_object('id', id, 'invoiceId', invoice_id, 'clientId', client_id, 'quoteId', quote_id_text, 'billingAddress', billing_address, 'totalAmount', total_amount, 'paidAmount', paid_amount, 'dueAmount', due_amount, 'paymentStatus', payment_status_code, 'paymentMethod', payment_method, 'currency', currency_code, 'dueDate', due_date, 'createdAt', to_char((created_at AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'::text), 'updatedAt', to_char((updated_at AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'::text), 'items', COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', ii.id, 'name', ii.name, 'quantity', ii.quantity, 'price', ii.price, 'taxPercent', ii.tax_percent) ORDER BY ii."position") AS jsonb_agg
           FROM public.invoice_items ii
          WHERE ((ii.invoice_id)::text = (i.id)::text)), '[]'::jsonb)) AS data
   FROM public.invoices i;

--
-- Name: v_invoices_list; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_invoices_list AS
 SELECT i.id,
    i.created_at,
    i.updated_at,
    jsonb_build_object('id', i.id, 'invoiceId', i.invoice_id, 'clientId', i.client_id, 'clientName', COALESCE(NULLIF(TRIM(BOTH FROM c.company_name), ''::text), c.client_name), 'quoteId', i.quote_id_text, 'totalAmount', i.total_amount, 'paidAmount', i.paid_amount, 'dueAmount', i.due_amount, 'paymentStatus', i.payment_status_code, 'paymentMethod', i.payment_method, 'currency', i.currency_code, 'dueDate', i.due_date, 'createdAt', to_char((i.created_at AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'::text), 'updatedAt', to_char((i.updated_at AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'::text)) AS data
   FROM (public.invoices i
     LEFT JOIN public.clients c ON (((c.id)::text = (i.client_id)::text)));

--
-- Name: v_quotations; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_quotations AS
 SELECT id,
    created_at,
    updated_at,
    jsonb_build_object('id', id, 'quoteId', quote_id, 'clientId', client_id, 'enquiryId', enquiry_id, 'status', status_code, 'currency', currency_code, 'discount', discount, 'subtotal', subtotal, 'taxTotal', tax_total, 'total', total, 'finalAmount', final_amount, 'clientResponseToken', client_response_token, 'clientRespondedAt',
        CASE
            WHEN (client_responded_at IS NULL) THEN NULL::text
            ELSE to_char((client_responded_at AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'::text)
        END, 'clientResponseAction', client_response_action, 'createdAt', to_char((created_at AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'::text), 'updatedAt', to_char((updated_at AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'::text), 'items', COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', qi.id, 'name', qi.name, 'quantity', qi.quantity, 'price', qi.price, 'taxPercent', qi.tax_percent) ORDER BY qi."position") AS jsonb_agg
           FROM public.quotation_items qi
          WHERE ((qi.quotation_id)::text = (q.id)::text)), '[]'::jsonb)) AS data
   FROM public.quotations q;

--
-- Name: v_quotations_list; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_quotations_list AS
 SELECT q.id,
    q.created_at,
    q.updated_at,
    jsonb_build_object('id', q.id, 'quoteId', q.quote_id, 'clientId', q.client_id, 'clientName', COALESCE(NULLIF(TRIM(BOTH FROM c.company_name), ''::text), c.client_name), 'enquiryId', q.enquiry_id, 'status', q.status_code, 'currency', q.currency_code, 'finalAmount', q.final_amount, 'total', q.total, 'createdAt', to_char((q.created_at AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'::text), 'updatedAt', to_char((q.updated_at AT TIME ZONE 'UTC'::text), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'::text)) AS data
   FROM (public.quotations q
     LEFT JOIN public.clients c ON (((c.id)::text = (q.client_id)::text)));

--
-- Name: webhook_deliveries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.webhook_deliveries (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    webhook_id character varying(64) NOT NULL,
    event character varying(128) NOT NULL,
    payload_json jsonb,
    status character varying(32) DEFAULT 'pending'::character varying NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    next_retry_at timestamp with time zone,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    delivered_at timestamp with time zone
);

ALTER TABLE ONLY public.webhook_deliveries FORCE ROW LEVEL SECURITY;

--
-- Name: webhooks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.webhooks (
    id character varying(64) NOT NULL,
    tenant_id character varying(64) NOT NULL,
    url character varying(1024) NOT NULL,
    secret_encrypted text NOT NULL,
    events jsonb DEFAULT '[]'::jsonb NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.webhooks FORCE ROW LEVEL SECURITY;

--
-- Name: accounting_remote_ids accounting_remote_ids_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounting_remote_ids
    ADD CONSTRAINT accounting_remote_ids_pkey PRIMARY KEY (id);

--
-- Name: accounting_sync_outbox accounting_sync_outbox_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounting_sync_outbox
    ADD CONSTRAINT accounting_sync_outbox_pkey PRIMARY KEY (id);

--
-- Name: accounting_sync_settings accounting_sync_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounting_sync_settings
    ADD CONSTRAINT accounting_sync_settings_pkey PRIMARY KEY (tenant_id);

--
-- Name: analytics_events analytics_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.analytics_events
    ADD CONSTRAINT analytics_events_pkey PRIMARY KEY (id);

--
-- Name: api_keys api_keys_key_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_keys
    ADD CONSTRAINT api_keys_key_hash_key UNIQUE (key_hash);

--
-- Name: api_keys api_keys_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_keys
    ADD CONSTRAINT api_keys_pkey PRIMARY KEY (id);

--
-- Name: appearance_settings appearance_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appearance_settings
    ADD CONSTRAINT appearance_settings_pkey PRIMARY KEY (tenant_id);

--
-- Name: audit_events audit_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_events
    ADD CONSTRAINT audit_events_pkey PRIMARY KEY (id);

--
-- Name: audit_requests audit_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_requests
    ADD CONSTRAINT audit_requests_pkey PRIMARY KEY (id);

--
-- Name: brevo_settings brevo_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.brevo_settings
    ADD CONSTRAINT brevo_settings_pkey PRIMARY KEY (tenant_id);

--
-- Name: bulk_import_jobs bulk_import_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bulk_import_jobs
    ADD CONSTRAINT bulk_import_jobs_pkey PRIMARY KEY (id);

--
-- Name: carrier_tracking_subscriptions carrier_tracking_subscriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.carrier_tracking_subscriptions
    ADD CONSTRAINT carrier_tracking_subscriptions_pkey PRIMARY KEY (id);

--
-- Name: clients clients_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.clients
    ADD CONSTRAINT clients_pkey PRIMARY KEY (id);

--
-- Name: contact_inquiries contact_inquiries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contact_inquiries
    ADD CONSTRAINT contact_inquiries_pkey PRIMARY KEY (id);

--
-- Name: crm_branding_settings crm_branding_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.crm_branding_settings
    ADD CONSTRAINT crm_branding_settings_pkey PRIMARY KEY (tenant_id);

--
-- Name: customs_jobs customs_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customs_jobs
    ADD CONSTRAINT customs_jobs_pkey PRIMARY KEY (id);

--
-- Name: customs_partner_settings customs_partner_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customs_partner_settings
    ADD CONSTRAINT customs_partner_settings_pkey PRIMARY KEY (tenant_id);

--
-- Name: demo_seed_marker demo_seed_marker_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.demo_seed_marker
    ADD CONSTRAINT demo_seed_marker_pkey PRIMARY KEY (tenant_id);

--
-- Name: doc_extract_jobs doc_extract_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.doc_extract_jobs
    ADD CONSTRAINT doc_extract_jobs_pkey PRIMARY KEY (id);

--
-- Name: email_templates email_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_templates
    ADD CONSTRAINT email_templates_pkey PRIMARY KEY (id);

--
-- Name: enquiries enquiries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_pkey PRIMARY KEY (id);

--
-- Name: enquiry_cargo_lines enquiry_cargo_lines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_cargo_lines
    ADD CONSTRAINT enquiry_cargo_lines_pkey PRIMARY KEY (id);

--
-- Name: enquiry_drafts enquiry_drafts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_drafts
    ADD CONSTRAINT enquiry_drafts_pkey PRIMARY KEY (id);

--
-- Name: enquiry_line_item_pricing_users enquiry_line_item_pricing_users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_line_item_pricing_users
    ADD CONSTRAINT enquiry_line_item_pricing_users_pkey PRIMARY KEY (line_item_id, user_id);

--
-- Name: enquiry_line_items enquiry_line_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_line_items
    ADD CONSTRAINT enquiry_line_items_pkey PRIMARY KEY (id);

--
-- Name: enquiry_pricing_quotes enquiry_pricing_quotes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_pricing_quotes
    ADD CONSTRAINT enquiry_pricing_quotes_pkey PRIMARY KEY (id);

--
-- Name: enquiry_pricing_users enquiry_pricing_users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_pricing_users
    ADD CONSTRAINT enquiry_pricing_users_pkey PRIMARY KEY (enquiry_id, user_id);

--
-- Name: enquiry_service_tags enquiry_service_tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_service_tags
    ADD CONSTRAINT enquiry_service_tags_pkey PRIMARY KEY (enquiry_id, tag);

--
-- Name: external_bookings external_bookings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_bookings
    ADD CONSTRAINT external_bookings_pkey PRIMARY KEY (id);

--
-- Name: freight_payment_intents freight_payment_intents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.freight_payment_intents
    ADD CONSTRAINT freight_payment_intents_pkey PRIMARY KEY (id);

--
-- Name: inbound_messages inbound_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbound_messages
    ADD CONSTRAINT inbound_messages_pkey PRIMARY KEY (id);

--
-- Name: invites invites_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invites
    ADD CONSTRAINT invites_pkey PRIMARY KEY (id);

--
-- Name: invites invites_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invites
    ADD CONSTRAINT invites_token_hash_key UNIQUE (token_hash);

--
-- Name: invoice_items invoice_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_items
    ADD CONSTRAINT invoice_items_pkey PRIMARY KEY (id);

--
-- Name: invoices invoices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_pkey PRIMARY KEY (id);

--
-- Name: lk_air_awb_type lk_air_awb_type_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_air_awb_type
    ADD CONSTRAINT lk_air_awb_type_pkey PRIMARY KEY (code);

--
-- Name: lk_cargo_category lk_cargo_category_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_cargo_category
    ADD CONSTRAINT lk_cargo_category_pkey PRIMARY KEY (code);

--
-- Name: lk_country lk_country_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_country
    ADD CONSTRAINT lk_country_pkey PRIMARY KEY (code);

--
-- Name: lk_currency lk_currency_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_currency
    ADD CONSTRAINT lk_currency_pkey PRIMARY KEY (code);

--
-- Name: lk_customer_type lk_customer_type_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_customer_type
    ADD CONSTRAINT lk_customer_type_pkey PRIMARY KEY (code);

--
-- Name: lk_email_template_category lk_email_template_category_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_email_template_category
    ADD CONSTRAINT lk_email_template_category_pkey PRIMARY KEY (code);

--
-- Name: lk_enquiry_source lk_enquiry_source_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_enquiry_source
    ADD CONSTRAINT lk_enquiry_source_pkey PRIMARY KEY (code);

--
-- Name: lk_enquiry_status lk_enquiry_status_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_enquiry_status
    ADD CONSTRAINT lk_enquiry_status_pkey PRIMARY KEY (code);

--
-- Name: lk_incoterm lk_incoterm_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_incoterm
    ADD CONSTRAINT lk_incoterm_pkey PRIMARY KEY (code);

--
-- Name: lk_invoice_payment_status lk_invoice_payment_status_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_invoice_payment_status
    ADD CONSTRAINT lk_invoice_payment_status_pkey PRIMARY KEY (code);

--
-- Name: lk_mode_type lk_mode_type_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_mode_type
    ADD CONSTRAINT lk_mode_type_pkey PRIMARY KEY (code);

--
-- Name: lk_packaging_type lk_packaging_type_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_packaging_type
    ADD CONSTRAINT lk_packaging_type_pkey PRIMARY KEY (code);

--
-- Name: lk_payment_collect_mode lk_payment_collect_mode_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_payment_collect_mode
    ADD CONSTRAINT lk_payment_collect_mode_pkey PRIMARY KEY (code);

--
-- Name: lk_pickup_delivery_type lk_pickup_delivery_type_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_pickup_delivery_type
    ADD CONSTRAINT lk_pickup_delivery_type_pkey PRIMARY KEY (code);

--
-- Name: lk_priority lk_priority_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_priority
    ADD CONSTRAINT lk_priority_pkey PRIMARY KEY (code);

--
-- Name: lk_quotation_status lk_quotation_status_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_quotation_status
    ADD CONSTRAINT lk_quotation_status_pkey PRIMARY KEY (code);

--
-- Name: lk_sea_container_type lk_sea_container_type_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_sea_container_type
    ADD CONSTRAINT lk_sea_container_type_pkey PRIMARY KEY (code);

--
-- Name: lk_service_type lk_service_type_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_service_type
    ADD CONSTRAINT lk_service_type_pkey PRIMARY KEY (code);

--
-- Name: lk_shipment_tracking_status lk_shipment_tracking_status_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_shipment_tracking_status
    ADD CONSTRAINT lk_shipment_tracking_status_pkey PRIMARY KEY (code);

--
-- Name: lk_shipment_type lk_shipment_type_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_shipment_type
    ADD CONSTRAINT lk_shipment_type_pkey PRIMARY KEY (code);

--
-- Name: lk_user_role lk_user_role_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_user_role
    ADD CONSTRAINT lk_user_role_pkey PRIMARY KEY (code);

--
-- Name: notification_outbox notification_outbox_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_outbox
    ADD CONSTRAINT notification_outbox_pkey PRIMARY KEY (id);

--
-- Name: nps_responses nps_responses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nps_responses
    ADD CONSTRAINT nps_responses_pkey PRIMARY KEY (id);

--
-- Name: pending_signups pending_signups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pending_signups
    ADD CONSTRAINT pending_signups_pkey PRIMARY KEY (id);

--
-- Name: pending_signups pending_signups_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pending_signups
    ADD CONSTRAINT pending_signups_token_hash_key UNIQUE (token_hash);

--
-- Name: plans plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plans
    ADD CONSTRAINT plans_pkey PRIMARY KEY (code);

--
-- Name: privacy_jobs privacy_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.privacy_jobs
    ADD CONSTRAINT privacy_jobs_pkey PRIMARY KEY (id);

--
-- Name: provider_usage_logs provider_usage_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_usage_logs
    ADD CONSTRAINT provider_usage_logs_pkey PRIMARY KEY (id);

--
-- Name: quotation_items quotation_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quotation_items
    ADD CONSTRAINT quotation_items_pkey PRIMARY KEY (id);

--
-- Name: quotations quotations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quotations
    ADD CONSTRAINT quotations_pkey PRIMARY KEY (id);

--
-- Name: rate_quote_cache rate_quote_cache_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rate_quote_cache
    ADD CONSTRAINT rate_quote_cache_pkey PRIMARY KEY (id);

--
-- Name: shipments shipments_invoice_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT shipments_invoice_id_key UNIQUE (invoice_id);

--
-- Name: shipments shipments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT shipments_pkey PRIMARY KEY (id);

--
-- Name: shipments shipments_tracking_public_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT shipments_tracking_public_id_key UNIQUE (tracking_public_id);

--
-- Name: stripe_webhook_events stripe_webhook_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stripe_webhook_events
    ADD CONSTRAINT stripe_webhook_events_pkey PRIMARY KEY (id);

--
-- Name: tenant_identity_providers tenant_identity_providers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_identity_providers
    ADD CONSTRAINT tenant_identity_providers_pkey PRIMARY KEY (id);

--
-- Name: tenant_identity_providers tenant_identity_providers_tenant_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_identity_providers
    ADD CONSTRAINT tenant_identity_providers_tenant_id_key UNIQUE (tenant_id);

--
-- Name: tenant_location_overrides tenant_location_overrides_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_location_overrides
    ADD CONSTRAINT tenant_location_overrides_pkey PRIMARY KEY (id);

--
-- Name: tenant_modules tenant_modules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_modules
    ADD CONSTRAINT tenant_modules_pkey PRIMARY KEY (tenant_id, module_code);

--
-- Name: tenant_onboarding tenant_onboarding_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_onboarding
    ADD CONSTRAINT tenant_onboarding_pkey PRIMARY KEY (tenant_id);

--
-- Name: tenant_subscriptions tenant_subscriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_subscriptions
    ADD CONSTRAINT tenant_subscriptions_pkey PRIMARY KEY (id);

--
-- Name: tenant_subscriptions tenant_subscriptions_tenant_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_subscriptions
    ADD CONSTRAINT tenant_subscriptions_tenant_id_key UNIQUE (tenant_id);

--
-- Name: tenants tenants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenants
    ADD CONSTRAINT tenants_pkey PRIMARY KEY (id);

--
-- Name: tenants tenants_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenants
    ADD CONSTRAINT tenants_slug_key UNIQUE (slug);

--
-- Name: ui_settings ui_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ui_settings
    ADD CONSTRAINT ui_settings_pkey PRIMARY KEY (tenant_id);

--
-- Name: accounting_sync_outbox uq_accounting_outbox_idempotency; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounting_sync_outbox
    ADD CONSTRAINT uq_accounting_outbox_idempotency UNIQUE (tenant_id, idempotency_key);

--
-- Name: accounting_remote_ids uq_accounting_remote; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounting_remote_ids
    ADD CONSTRAINT uq_accounting_remote UNIQUE (tenant_id, provider, entity_type, local_id);

--
-- Name: carrier_tracking_subscriptions uq_carrier_sub_ext; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.carrier_tracking_subscriptions
    ADD CONSTRAINT uq_carrier_sub_ext UNIQUE (tenant_id, provider, external_ref);

--
-- Name: usage_counters uq_usage_counter; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usage_counters
    ADD CONSTRAINT uq_usage_counter UNIQUE (tenant_id, metric, period_key);

--
-- Name: usage_counters usage_counters_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usage_counters
    ADD CONSTRAINT usage_counters_pkey PRIMARY KEY (id);

--
-- Name: user_mfa_secrets user_mfa_secrets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_mfa_secrets
    ADD CONSTRAINT user_mfa_secrets_pkey PRIMARY KEY (user_id);

--
-- Name: user_sessions user_sessions_jti_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_sessions
    ADD CONSTRAINT user_sessions_jti_key UNIQUE (jti);

--
-- Name: user_sessions user_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_sessions
    ADD CONSTRAINT user_sessions_pkey PRIMARY KEY (id);

--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

--
-- Name: webhook_deliveries webhook_deliveries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.webhook_deliveries
    ADD CONSTRAINT webhook_deliveries_pkey PRIMARY KEY (id);

--
-- Name: webhooks webhooks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.webhooks
    ADD CONSTRAINT webhooks_pkey PRIMARY KEY (id);

--
-- Name: ix_accounting_outbox_next_retry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_accounting_outbox_next_retry ON public.accounting_sync_outbox USING btree (next_retry_at);

--
-- Name: ix_accounting_outbox_tenant_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_accounting_outbox_tenant_status ON public.accounting_sync_outbox USING btree (tenant_id, status);

--
-- Name: ix_accounting_remote_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_accounting_remote_tenant ON public.accounting_remote_ids USING btree (tenant_id);

--
-- Name: ix_analytics_events_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_analytics_events_created_at ON public.analytics_events USING btree (created_at);

--
-- Name: ix_analytics_events_event; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_analytics_events_event ON public.analytics_events USING btree (event);

--
-- Name: ix_analytics_events_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_analytics_events_tenant_id ON public.analytics_events USING btree (tenant_id);

--
-- Name: ix_api_keys_key_prefix; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_api_keys_key_prefix ON public.api_keys USING btree (key_prefix);

--
-- Name: ix_api_keys_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_api_keys_tenant_id ON public.api_keys USING btree (tenant_id);

--
-- Name: ix_audit_events_action; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_audit_events_action ON public.audit_events USING btree (action);

--
-- Name: ix_audit_events_actor_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_audit_events_actor_user_id ON public.audit_events USING btree (actor_user_id);

--
-- Name: ix_audit_events_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_audit_events_created_at ON public.audit_events USING btree (created_at);

--
-- Name: ix_audit_events_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_audit_events_tenant_id ON public.audit_events USING btree (tenant_id);

--
-- Name: ix_audit_requests_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_audit_requests_email ON public.audit_requests USING btree (contact_email);

--
-- Name: ix_audit_requests_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_audit_requests_status ON public.audit_requests USING btree (status);

--
-- Name: ix_bulk_import_jobs_status_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_bulk_import_jobs_status_created ON public.bulk_import_jobs USING btree (status, created_at DESC);

--
-- Name: ix_bulk_import_jobs_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_bulk_import_jobs_tenant_id ON public.bulk_import_jobs USING btree (tenant_id);

--
-- Name: ix_carrier_tracking_subscriptions_external_ref; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_carrier_tracking_subscriptions_external_ref ON public.carrier_tracking_subscriptions USING btree (external_ref);

--
-- Name: ix_carrier_tracking_subscriptions_provider; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_carrier_tracking_subscriptions_provider ON public.carrier_tracking_subscriptions USING btree (provider);

--
-- Name: ix_carrier_tracking_subscriptions_shipment_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_carrier_tracking_subscriptions_shipment_id ON public.carrier_tracking_subscriptions USING btree (shipment_id);

--
-- Name: ix_carrier_tracking_subscriptions_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_carrier_tracking_subscriptions_tenant_id ON public.carrier_tracking_subscriptions USING btree (tenant_id);

--
-- Name: ix_clients_country; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_clients_country ON public.clients USING btree (country_code);

--
-- Name: ix_clients_created_at_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_clients_created_at_id ON public.clients USING btree (created_at DESC, id DESC);

--
-- Name: ix_clients_status_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_clients_status_created ON public.clients USING btree (status, created_at DESC);

--
-- Name: ix_clients_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_clients_tenant_id ON public.clients USING btree (tenant_id);

--
-- Name: ix_contact_inquiries_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_contact_inquiries_created ON public.contact_inquiries USING btree (created_at);

--
-- Name: ix_contact_inquiries_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_contact_inquiries_status ON public.contact_inquiries USING btree (status);

--
-- Name: ix_customs_jobs_client_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_customs_jobs_client_id ON public.customs_jobs USING btree (client_id);

--
-- Name: ix_customs_jobs_enquiry_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_customs_jobs_enquiry_id ON public.customs_jobs USING btree (enquiry_id);

--
-- Name: ix_customs_jobs_shipment_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_customs_jobs_shipment_id ON public.customs_jobs USING btree (shipment_id);

--
-- Name: ix_customs_jobs_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_customs_jobs_status ON public.customs_jobs USING btree (status);

--
-- Name: ix_customs_jobs_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_customs_jobs_tenant_id ON public.customs_jobs USING btree (tenant_id);

--
-- Name: ix_doc_extract_jobs_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_doc_extract_jobs_tenant_id ON public.doc_extract_jobs USING btree (tenant_id);

--
-- Name: ix_email_templates_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_email_templates_tenant_id ON public.email_templates USING btree (tenant_id);

--
-- Name: ix_enq_pq_enquiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enq_pq_enquiry ON public.enquiry_pricing_quotes USING btree (enquiry_id);

--
-- Name: ix_enq_pq_line_item; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enq_pq_line_item ON public.enquiry_pricing_quotes USING btree (line_item_id);

--
-- Name: ix_enq_pq_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enq_pq_user ON public.enquiry_pricing_quotes USING btree (user_id);

--
-- Name: ix_enquiries_assigned_sales; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enquiries_assigned_sales ON public.enquiries USING btree (assigned_sales_user_id);

--
-- Name: ix_enquiries_client_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enquiries_client_id ON public.enquiries USING btree (client_id);

--
-- Name: ix_enquiries_created_at_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enquiries_created_at_id ON public.enquiries USING btree (created_at DESC, id DESC);

--
-- Name: ix_enquiries_sales_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enquiries_sales_created ON public.enquiries USING btree (assigned_sales_user_id, created_at DESC) WHERE (assigned_sales_user_id IS NOT NULL);

--
-- Name: ix_enquiries_service; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enquiries_service ON public.enquiries USING btree (service_type_code);

--
-- Name: ix_enquiries_shipment; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enquiries_shipment ON public.enquiries USING btree (shipment_type_code);

--
-- Name: ix_enquiries_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enquiries_status ON public.enquiries USING btree (status_code);

--
-- Name: ix_enquiries_status_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enquiries_status_created ON public.enquiries USING btree (status_code, created_at DESC);

--
-- Name: ix_enquiries_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enquiries_tenant_id ON public.enquiries USING btree (tenant_id);

--
-- Name: ix_enquiry_cargo_lines_enquiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enquiry_cargo_lines_enquiry ON public.enquiry_cargo_lines USING btree (enquiry_id);

--
-- Name: ix_enquiry_cargo_lines_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enquiry_cargo_lines_tenant_id ON public.enquiry_cargo_lines USING btree (tenant_id);

--
-- Name: ix_enquiry_drafts_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enquiry_drafts_tenant_id ON public.enquiry_drafts USING btree (tenant_id);

--
-- Name: ix_enquiry_line_item_pricing_users_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enquiry_line_item_pricing_users_tenant_id ON public.enquiry_line_item_pricing_users USING btree (tenant_id);

--
-- Name: ix_enquiry_line_items_enquiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enquiry_line_items_enquiry ON public.enquiry_line_items USING btree (enquiry_id);

--
-- Name: ix_enquiry_line_items_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enquiry_line_items_tenant_id ON public.enquiry_line_items USING btree (tenant_id);

--
-- Name: ix_enquiry_pricing_quotes_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enquiry_pricing_quotes_tenant_id ON public.enquiry_pricing_quotes USING btree (tenant_id);

--
-- Name: ix_enquiry_pricing_users_enquiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enquiry_pricing_users_enquiry ON public.enquiry_pricing_users USING btree (enquiry_id);

--
-- Name: ix_enquiry_pricing_users_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enquiry_pricing_users_tenant_id ON public.enquiry_pricing_users USING btree (tenant_id);

--
-- Name: ix_enquiry_service_tags_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enquiry_service_tags_tenant_id ON public.enquiry_service_tags USING btree (tenant_id);

--
-- Name: ix_external_bookings_enquiry_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_external_bookings_enquiry_id ON public.external_bookings USING btree (enquiry_id);

--
-- Name: ix_external_bookings_provider; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_external_bookings_provider ON public.external_bookings USING btree (provider);

--
-- Name: ix_external_bookings_shipment_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_external_bookings_shipment_id ON public.external_bookings USING btree (shipment_id);

--
-- Name: ix_external_bookings_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_external_bookings_tenant_id ON public.external_bookings USING btree (tenant_id);

--
-- Name: ix_freight_payment_intents_invoice_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_freight_payment_intents_invoice_id ON public.freight_payment_intents USING btree (invoice_id);

--
-- Name: ix_freight_payment_intents_provider_ref; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_freight_payment_intents_provider_ref ON public.freight_payment_intents USING btree (provider_ref);

--
-- Name: ix_freight_payment_intents_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_freight_payment_intents_tenant_id ON public.freight_payment_intents USING btree (tenant_id);

--
-- Name: ix_inbound_messages_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_inbound_messages_tenant_id ON public.inbound_messages USING btree (tenant_id);

--
-- Name: ix_invites_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_invites_tenant_id ON public.invites USING btree (tenant_id);

--
-- Name: ix_invoice_items_invoice; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_invoice_items_invoice ON public.invoice_items USING btree (invoice_id);

--
-- Name: ix_invoice_items_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_invoice_items_tenant_id ON public.invoice_items USING btree (tenant_id);

--
-- Name: ix_invoices_client_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_invoices_client_id ON public.invoices USING btree (client_id);

--
-- Name: ix_invoices_created_at_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_invoices_created_at_id ON public.invoices USING btree (created_at DESC, id DESC);

--
-- Name: ix_invoices_payment_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_invoices_payment_created ON public.invoices USING btree (payment_status_code, created_at DESC);

--
-- Name: ix_invoices_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_invoices_tenant_id ON public.invoices USING btree (tenant_id);

--
-- Name: ix_mv_rpt_clients_id; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ix_mv_rpt_clients_id ON public.mv_rpt_clients USING btree (id);

--
-- Name: ix_mv_rpt_enquiries_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_mv_rpt_enquiries_created ON public.mv_rpt_enquiries USING btree (created_at DESC);

--
-- Name: ix_mv_rpt_enquiries_id; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ix_mv_rpt_enquiries_id ON public.mv_rpt_enquiries USING btree (id);

--
-- Name: ix_mv_rpt_invoices_client; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_mv_rpt_invoices_client ON public.mv_rpt_invoices USING btree (client_id);

--
-- Name: ix_mv_rpt_invoices_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_mv_rpt_invoices_created ON public.mv_rpt_invoices USING btree (created_at DESC);

--
-- Name: ix_mv_rpt_invoices_id; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ix_mv_rpt_invoices_id ON public.mv_rpt_invoices USING btree (id);

--
-- Name: ix_mv_rpt_quotations_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_mv_rpt_quotations_created ON public.mv_rpt_quotations USING btree (created_at DESC);

--
-- Name: ix_mv_rpt_quotations_enquiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_mv_rpt_quotations_enquiry ON public.mv_rpt_quotations USING btree (enquiry_id);

--
-- Name: ix_mv_rpt_quotations_id; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ix_mv_rpt_quotations_id ON public.mv_rpt_quotations USING btree (id);

--
-- Name: ix_notification_outbox_tenant_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_notification_outbox_tenant_status ON public.notification_outbox USING btree (tenant_id, status);

--
-- Name: ix_nps_responses_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_nps_responses_tenant_id ON public.nps_responses USING btree (tenant_id);

--
-- Name: ix_pending_signups_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pending_signups_email ON public.pending_signups USING btree (email);

--
-- Name: ix_pending_signups_slug; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pending_signups_slug ON public.pending_signups USING btree (slug);

--
-- Name: ix_privacy_jobs_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_privacy_jobs_tenant_id ON public.privacy_jobs USING btree (tenant_id);

--
-- Name: ix_provider_usage_logs_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_usage_logs_created_at ON public.provider_usage_logs USING btree (created_at);

--
-- Name: ix_provider_usage_logs_provider; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_usage_logs_provider ON public.provider_usage_logs USING btree (provider);

--
-- Name: ix_provider_usage_logs_shipment_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_usage_logs_shipment_id ON public.provider_usage_logs USING btree (shipment_id);

--
-- Name: ix_provider_usage_logs_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_provider_usage_logs_tenant_id ON public.provider_usage_logs USING btree (tenant_id);

--
-- Name: ix_quotation_items_quotation; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_quotation_items_quotation ON public.quotation_items USING btree (quotation_id);

--
-- Name: ix_quotation_items_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_quotation_items_tenant_id ON public.quotation_items USING btree (tenant_id);

--
-- Name: ix_quotations_client_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_quotations_client_id ON public.quotations USING btree (client_id);

--
-- Name: ix_quotations_created_at_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_quotations_created_at_id ON public.quotations USING btree (created_at DESC, id DESC);

--
-- Name: ix_quotations_enquiry_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_quotations_enquiry_id ON public.quotations USING btree (enquiry_id);

--
-- Name: ix_quotations_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_quotations_status ON public.quotations USING btree (status_code);

--
-- Name: ix_quotations_status_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_quotations_status_created ON public.quotations USING btree (status_code, created_at DESC);

--
-- Name: ix_quotations_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_quotations_tenant_id ON public.quotations USING btree (tenant_id);

--
-- Name: ix_rate_quote_cache_enquiry_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_rate_quote_cache_enquiry_id ON public.rate_quote_cache USING btree (enquiry_id);

--
-- Name: ix_rate_quote_cache_expires_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_rate_quote_cache_expires_at ON public.rate_quote_cache USING btree (expires_at);

--
-- Name: ix_rate_quote_cache_provider; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_rate_quote_cache_provider ON public.rate_quote_cache USING btree (provider);

--
-- Name: ix_rate_quote_cache_request_hash; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_rate_quote_cache_request_hash ON public.rate_quote_cache USING btree (request_hash);

--
-- Name: ix_rate_quote_cache_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_rate_quote_cache_tenant_id ON public.rate_quote_cache USING btree (tenant_id);

--
-- Name: ix_shipments_awb_number; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_shipments_awb_number ON public.shipments USING btree (awb_number);

--
-- Name: ix_shipments_carrier_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_shipments_carrier_code ON public.shipments USING btree (carrier_code);

--
-- Name: ix_shipments_client_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_shipments_client_id ON public.shipments USING btree (client_id);

--
-- Name: ix_shipments_container_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_shipments_container_id ON public.shipments USING btree (container_id);

--
-- Name: ix_shipments_external_provider; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_shipments_external_provider ON public.shipments USING btree (external_provider);

--
-- Name: ix_shipments_flight_iata; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_shipments_flight_iata ON public.shipments USING btree (flight_iata);

--
-- Name: ix_shipments_service_type_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_shipments_service_type_code ON public.shipments USING btree (tenant_id, service_type_code);

--
-- Name: ix_shipments_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_shipments_tenant_id ON public.shipments USING btree (tenant_id);

--
-- Name: ix_shipments_tracking_public_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_shipments_tracking_public_id ON public.shipments USING btree (tracking_public_id);

--
-- Name: ix_shipments_updated_at_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_shipments_updated_at_id ON public.shipments USING btree (updated_at DESC, id DESC);

--
-- Name: ix_shipments_vessel_imo; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_shipments_vessel_imo ON public.shipments USING btree (vessel_imo);

--
-- Name: ix_shipments_vizion_reference_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_shipments_vizion_reference_id ON public.shipments USING btree (vizion_reference_id);

--
-- Name: ix_tenant_location_overrides_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tenant_location_overrides_tenant ON public.tenant_location_overrides USING btree (tenant_id);

--
-- Name: ix_tenant_modules_tenant_enabled; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tenant_modules_tenant_enabled ON public.tenant_modules USING btree (tenant_id, enabled);

--
-- Name: ix_tenants_custom_domain; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ix_tenants_custom_domain ON public.tenants USING btree (custom_domain) WHERE (custom_domain IS NOT NULL);

--
-- Name: ix_tenants_expires_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tenants_expires_at ON public.tenants USING btree (expires_at) WHERE (expires_at IS NOT NULL);

--
-- Name: ix_tenants_slug; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tenants_slug ON public.tenants USING btree (slug);

--
-- Name: ix_tenants_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tenants_status ON public.tenants USING btree (status);

--
-- Name: ix_usage_counters_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_usage_counters_tenant_id ON public.usage_counters USING btree (tenant_id);

--
-- Name: ix_user_mfa_secrets_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_user_mfa_secrets_tenant_id ON public.user_mfa_secrets USING btree (tenant_id);

--
-- Name: ix_user_sessions_jti; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_user_sessions_jti ON public.user_sessions USING btree (jti);

--
-- Name: ix_user_sessions_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_user_sessions_tenant_id ON public.user_sessions USING btree (tenant_id);

--
-- Name: ix_user_sessions_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_user_sessions_user_id ON public.user_sessions USING btree (user_id);

--
-- Name: ix_users_client_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_users_client_id ON public.users USING btree (client_id);

--
-- Name: ix_users_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_users_email ON public.users USING btree (email);

--
-- Name: ix_users_role_email_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_users_role_email_id ON public.users USING btree (role, email, id);

--
-- Name: ix_users_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_users_tenant_id ON public.users USING btree (tenant_id);

--
-- Name: ix_webhook_deliveries_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_webhook_deliveries_tenant_id ON public.webhook_deliveries USING btree (tenant_id);

--
-- Name: ix_webhook_deliveries_webhook_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_webhook_deliveries_webhook_id ON public.webhook_deliveries USING btree (webhook_id);

--
-- Name: ix_webhooks_tenant_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_webhooks_tenant_id ON public.webhooks USING btree (tenant_id);

--
-- Name: uq_tenant_location_overrides_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_tenant_location_overrides_name ON public.tenant_location_overrides USING btree (tenant_id, kind, country_code, lower((name)::text));

--
-- Name: uq_users_platform_email; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_users_platform_email ON public.users USING btree (email) WHERE ((tenant_id IS NULL) AND (is_platform_admin = true));

--
-- Name: uq_users_tenant_email; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_users_tenant_email ON public.users USING btree (tenant_id, email) WHERE (tenant_id IS NOT NULL);

--
-- Name: uq_users_tenant_portal_client; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_users_tenant_portal_client ON public.users USING btree (tenant_id, client_id) WHERE (((role)::text = 'client_portal'::text) AND (client_id IS NOT NULL));

--
-- Name: accounting_remote_ids accounting_remote_ids_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounting_remote_ids
    ADD CONSTRAINT accounting_remote_ids_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: accounting_sync_outbox accounting_sync_outbox_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounting_sync_outbox
    ADD CONSTRAINT accounting_sync_outbox_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: accounting_sync_settings accounting_sync_settings_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounting_sync_settings
    ADD CONSTRAINT accounting_sync_settings_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: analytics_events analytics_events_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.analytics_events
    ADD CONSTRAINT analytics_events_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: api_keys api_keys_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_keys
    ADD CONSTRAINT api_keys_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: appearance_settings appearance_settings_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appearance_settings
    ADD CONSTRAINT appearance_settings_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: audit_events audit_events_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_events
    ADD CONSTRAINT audit_events_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: bulk_import_jobs bulk_import_jobs_created_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bulk_import_jobs
    ADD CONSTRAINT bulk_import_jobs_created_by_user_id_fkey FOREIGN KEY (created_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: carrier_tracking_subscriptions carrier_tracking_subscriptions_shipment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.carrier_tracking_subscriptions
    ADD CONSTRAINT carrier_tracking_subscriptions_shipment_id_fkey FOREIGN KEY (shipment_id) REFERENCES public.shipments(id) ON DELETE CASCADE;

--
-- Name: carrier_tracking_subscriptions carrier_tracking_subscriptions_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.carrier_tracking_subscriptions
    ADD CONSTRAINT carrier_tracking_subscriptions_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: clients clients_country_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.clients
    ADD CONSTRAINT clients_country_code_fkey FOREIGN KEY (country_code) REFERENCES public.lk_country(code) ON DELETE RESTRICT;

--
-- Name: customs_jobs customs_jobs_client_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customs_jobs
    ADD CONSTRAINT customs_jobs_client_id_fkey FOREIGN KEY (client_id) REFERENCES public.clients(id) ON DELETE SET NULL;

--
-- Name: customs_jobs customs_jobs_enquiry_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customs_jobs
    ADD CONSTRAINT customs_jobs_enquiry_id_fkey FOREIGN KEY (enquiry_id) REFERENCES public.enquiries(id) ON DELETE SET NULL;

--
-- Name: customs_jobs customs_jobs_shipment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customs_jobs
    ADD CONSTRAINT customs_jobs_shipment_id_fkey FOREIGN KEY (shipment_id) REFERENCES public.shipments(id) ON DELETE SET NULL;

--
-- Name: customs_jobs customs_jobs_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customs_jobs
    ADD CONSTRAINT customs_jobs_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: customs_partner_settings customs_partner_settings_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customs_partner_settings
    ADD CONSTRAINT customs_partner_settings_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: doc_extract_jobs doc_extract_jobs_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.doc_extract_jobs
    ADD CONSTRAINT doc_extract_jobs_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: email_templates email_templates_category_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_templates
    ADD CONSTRAINT email_templates_category_code_fkey FOREIGN KEY (category_code) REFERENCES public.lk_email_template_category(code) ON DELETE RESTRICT;

--
-- Name: enquiries enquiries_air_awb_type_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_air_awb_type_code_fkey FOREIGN KEY (air_awb_type_code) REFERENCES public.lk_air_awb_type(code) ON DELETE RESTRICT;

--
-- Name: enquiries enquiries_assigned_sales_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_assigned_sales_user_id_fkey FOREIGN KEY (assigned_sales_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: enquiries enquiries_cargo_category_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_cargo_category_code_fkey FOREIGN KEY (cargo_category_code) REFERENCES public.lk_cargo_category(code) ON DELETE RESTRICT;

--
-- Name: enquiries enquiries_client_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_client_id_fkey FOREIGN KEY (client_id) REFERENCES public.clients(id) ON DELETE RESTRICT;

--
-- Name: enquiries enquiries_currency_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_currency_code_fkey FOREIGN KEY (currency_code) REFERENCES public.lk_currency(code) ON DELETE RESTRICT;

--
-- Name: enquiries enquiries_customer_type_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_customer_type_code_fkey FOREIGN KEY (customer_type_code) REFERENCES public.lk_customer_type(code) ON DELETE RESTRICT;

--
-- Name: enquiries enquiries_delivery_type_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_delivery_type_code_fkey FOREIGN KEY (delivery_type_code) REFERENCES public.lk_pickup_delivery_type(code) ON DELETE RESTRICT;

--
-- Name: enquiries enquiries_dest_country_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_dest_country_code_fkey FOREIGN KEY (dest_country_code) REFERENCES public.lk_country(code) ON DELETE RESTRICT;

--
-- Name: enquiries enquiries_enquiry_source_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_enquiry_source_code_fkey FOREIGN KEY (enquiry_source_code) REFERENCES public.lk_enquiry_source(code) ON DELETE RESTRICT;

--
-- Name: enquiries enquiries_incoterm_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_incoterm_code_fkey FOREIGN KEY (incoterm_code) REFERENCES public.lk_incoterm(code) ON DELETE RESTRICT;

--
-- Name: enquiries enquiries_mode_type_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_mode_type_code_fkey FOREIGN KEY (mode_type_code) REFERENCES public.lk_mode_type(code) ON DELETE RESTRICT;

--
-- Name: enquiries enquiries_origin_country_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_origin_country_code_fkey FOREIGN KEY (origin_country_code) REFERENCES public.lk_country(code) ON DELETE RESTRICT;

--
-- Name: enquiries enquiries_packaging_type_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_packaging_type_code_fkey FOREIGN KEY (packaging_type_code) REFERENCES public.lk_packaging_type(code) ON DELETE RESTRICT;

--
-- Name: enquiries enquiries_payment_collect_mode_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_payment_collect_mode_code_fkey FOREIGN KEY (payment_collect_mode_code) REFERENCES public.lk_payment_collect_mode(code) ON DELETE RESTRICT;

--
-- Name: enquiries enquiries_pickup_type_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_pickup_type_code_fkey FOREIGN KEY (pickup_type_code) REFERENCES public.lk_pickup_delivery_type(code) ON DELETE RESTRICT;

--
-- Name: enquiries enquiries_priority_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_priority_code_fkey FOREIGN KEY (priority_code) REFERENCES public.lk_priority(code) ON DELETE RESTRICT;

--
-- Name: enquiries enquiries_sea_container_type_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_sea_container_type_code_fkey FOREIGN KEY (sea_container_type_code) REFERENCES public.lk_sea_container_type(code) ON DELETE RESTRICT;

--
-- Name: enquiries enquiries_service_type_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_service_type_code_fkey FOREIGN KEY (service_type_code) REFERENCES public.lk_service_type(code) ON DELETE RESTRICT;

--
-- Name: enquiries enquiries_shipment_type_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_shipment_type_code_fkey FOREIGN KEY (shipment_type_code) REFERENCES public.lk_shipment_type(code) ON DELETE RESTRICT;

--
-- Name: enquiries enquiries_status_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT enquiries_status_code_fkey FOREIGN KEY (status_code) REFERENCES public.lk_enquiry_status(code) ON DELETE RESTRICT;

--
-- Name: enquiry_cargo_lines enquiry_cargo_lines_enquiry_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_cargo_lines
    ADD CONSTRAINT enquiry_cargo_lines_enquiry_id_fkey FOREIGN KEY (enquiry_id) REFERENCES public.enquiries(id) ON DELETE CASCADE;

--
-- Name: enquiry_cargo_lines enquiry_cargo_lines_packaging_type_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_cargo_lines
    ADD CONSTRAINT enquiry_cargo_lines_packaging_type_code_fkey FOREIGN KEY (packaging_type_code) REFERENCES public.lk_packaging_type(code) ON DELETE RESTRICT;

--
-- Name: enquiry_drafts enquiry_drafts_source_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_drafts
    ADD CONSTRAINT enquiry_drafts_source_message_id_fkey FOREIGN KEY (source_message_id) REFERENCES public.inbound_messages(id) ON DELETE SET NULL;

--
-- Name: enquiry_drafts enquiry_drafts_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_drafts
    ADD CONSTRAINT enquiry_drafts_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: enquiry_line_item_pricing_users enquiry_line_item_pricing_users_line_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_line_item_pricing_users
    ADD CONSTRAINT enquiry_line_item_pricing_users_line_item_id_fkey FOREIGN KEY (line_item_id) REFERENCES public.enquiry_line_items(id) ON DELETE CASCADE;

--
-- Name: enquiry_line_item_pricing_users enquiry_line_item_pricing_users_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_line_item_pricing_users
    ADD CONSTRAINT enquiry_line_item_pricing_users_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: enquiry_line_items enquiry_line_items_enquiry_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_line_items
    ADD CONSTRAINT enquiry_line_items_enquiry_id_fkey FOREIGN KEY (enquiry_id) REFERENCES public.enquiries(id) ON DELETE CASCADE;

--
-- Name: enquiry_pricing_quotes enquiry_pricing_quotes_currency_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_pricing_quotes
    ADD CONSTRAINT enquiry_pricing_quotes_currency_code_fkey FOREIGN KEY (currency_code) REFERENCES public.lk_currency(code) ON DELETE RESTRICT;

--
-- Name: enquiry_pricing_quotes enquiry_pricing_quotes_enquiry_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_pricing_quotes
    ADD CONSTRAINT enquiry_pricing_quotes_enquiry_id_fkey FOREIGN KEY (enquiry_id) REFERENCES public.enquiries(id) ON DELETE CASCADE;

--
-- Name: enquiry_pricing_quotes enquiry_pricing_quotes_line_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_pricing_quotes
    ADD CONSTRAINT enquiry_pricing_quotes_line_item_id_fkey FOREIGN KEY (line_item_id) REFERENCES public.enquiry_line_items(id) ON DELETE CASCADE;

--
-- Name: enquiry_pricing_quotes enquiry_pricing_quotes_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_pricing_quotes
    ADD CONSTRAINT enquiry_pricing_quotes_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: enquiry_pricing_users enquiry_pricing_users_enquiry_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_pricing_users
    ADD CONSTRAINT enquiry_pricing_users_enquiry_id_fkey FOREIGN KEY (enquiry_id) REFERENCES public.enquiries(id) ON DELETE CASCADE;

--
-- Name: enquiry_pricing_users enquiry_pricing_users_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_pricing_users
    ADD CONSTRAINT enquiry_pricing_users_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: enquiry_service_tags enquiry_service_tags_enquiry_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_service_tags
    ADD CONSTRAINT enquiry_service_tags_enquiry_id_fkey FOREIGN KEY (enquiry_id) REFERENCES public.enquiries(id) ON DELETE CASCADE;

--
-- Name: external_bookings external_bookings_enquiry_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_bookings
    ADD CONSTRAINT external_bookings_enquiry_id_fkey FOREIGN KEY (enquiry_id) REFERENCES public.enquiries(id) ON DELETE SET NULL;

--
-- Name: external_bookings external_bookings_quotation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_bookings
    ADD CONSTRAINT external_bookings_quotation_id_fkey FOREIGN KEY (quotation_id) REFERENCES public.quotations(id) ON DELETE SET NULL;

--
-- Name: external_bookings external_bookings_shipment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_bookings
    ADD CONSTRAINT external_bookings_shipment_id_fkey FOREIGN KEY (shipment_id) REFERENCES public.shipments(id) ON DELETE SET NULL;

--
-- Name: external_bookings external_bookings_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_bookings
    ADD CONSTRAINT external_bookings_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: brevo_settings fk_brevo_settings_tenant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.brevo_settings
    ADD CONSTRAINT fk_brevo_settings_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: bulk_import_jobs fk_bulk_import_jobs_tenant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bulk_import_jobs
    ADD CONSTRAINT fk_bulk_import_jobs_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: clients fk_clients_tenant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.clients
    ADD CONSTRAINT fk_clients_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: crm_branding_settings fk_crm_branding_settings_tenant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.crm_branding_settings
    ADD CONSTRAINT fk_crm_branding_settings_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: demo_seed_marker fk_demo_seed_marker_tenant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.demo_seed_marker
    ADD CONSTRAINT fk_demo_seed_marker_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: email_templates fk_email_templates_tenant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_templates
    ADD CONSTRAINT fk_email_templates_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: enquiries fk_enquiries_tenant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiries
    ADD CONSTRAINT fk_enquiries_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: enquiry_cargo_lines fk_enquiry_cargo_lines_tenant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_cargo_lines
    ADD CONSTRAINT fk_enquiry_cargo_lines_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: enquiry_line_item_pricing_users fk_enquiry_line_item_pricing_users_tenant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_line_item_pricing_users
    ADD CONSTRAINT fk_enquiry_line_item_pricing_users_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: enquiry_line_items fk_enquiry_line_items_tenant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_line_items
    ADD CONSTRAINT fk_enquiry_line_items_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: enquiry_pricing_quotes fk_enquiry_pricing_quotes_tenant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_pricing_quotes
    ADD CONSTRAINT fk_enquiry_pricing_quotes_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: enquiry_pricing_users fk_enquiry_pricing_users_tenant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_pricing_users
    ADD CONSTRAINT fk_enquiry_pricing_users_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: enquiry_service_tags fk_enquiry_service_tags_tenant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enquiry_service_tags
    ADD CONSTRAINT fk_enquiry_service_tags_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: invoice_items fk_invoice_items_tenant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_items
    ADD CONSTRAINT fk_invoice_items_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: invoices fk_invoices_tenant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT fk_invoices_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: quotation_items fk_quotation_items_tenant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quotation_items
    ADD CONSTRAINT fk_quotation_items_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: quotations fk_quotations_tenant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quotations
    ADD CONSTRAINT fk_quotations_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: shipments fk_shipments_tenant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT fk_shipments_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: ui_settings fk_ui_settings_tenant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ui_settings
    ADD CONSTRAINT fk_ui_settings_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: users fk_users_tenant; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT fk_users_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: freight_payment_intents freight_payment_intents_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.freight_payment_intents
    ADD CONSTRAINT freight_payment_intents_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.invoices(id) ON DELETE CASCADE;

--
-- Name: freight_payment_intents freight_payment_intents_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.freight_payment_intents
    ADD CONSTRAINT freight_payment_intents_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: inbound_messages inbound_messages_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbound_messages
    ADD CONSTRAINT inbound_messages_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: invites invites_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invites
    ADD CONSTRAINT invites_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: invoice_items invoice_items_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_items
    ADD CONSTRAINT invoice_items_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.invoices(id) ON DELETE CASCADE;

--
-- Name: invoices invoices_client_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_client_id_fkey FOREIGN KEY (client_id) REFERENCES public.clients(id) ON DELETE RESTRICT;

--
-- Name: invoices invoices_currency_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_currency_code_fkey FOREIGN KEY (currency_code) REFERENCES public.lk_currency(code) ON DELETE RESTRICT;

--
-- Name: invoices invoices_payment_status_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_payment_status_code_fkey FOREIGN KEY (payment_status_code) REFERENCES public.lk_invoice_payment_status(code) ON DELETE RESTRICT;

--
-- Name: lk_mode_type lk_mode_type_service_type_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lk_mode_type
    ADD CONSTRAINT lk_mode_type_service_type_code_fkey FOREIGN KEY (service_type_code) REFERENCES public.lk_service_type(code) ON DELETE RESTRICT;

--
-- Name: notification_outbox notification_outbox_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_outbox
    ADD CONSTRAINT notification_outbox_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: nps_responses nps_responses_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nps_responses
    ADD CONSTRAINT nps_responses_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: privacy_jobs privacy_jobs_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.privacy_jobs
    ADD CONSTRAINT privacy_jobs_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: provider_usage_logs provider_usage_logs_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_usage_logs
    ADD CONSTRAINT provider_usage_logs_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: quotation_items quotation_items_quotation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quotation_items
    ADD CONSTRAINT quotation_items_quotation_id_fkey FOREIGN KEY (quotation_id) REFERENCES public.quotations(id) ON DELETE CASCADE;

--
-- Name: quotations quotations_client_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quotations
    ADD CONSTRAINT quotations_client_id_fkey FOREIGN KEY (client_id) REFERENCES public.clients(id) ON DELETE RESTRICT;

--
-- Name: quotations quotations_currency_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quotations
    ADD CONSTRAINT quotations_currency_code_fkey FOREIGN KEY (currency_code) REFERENCES public.lk_currency(code) ON DELETE RESTRICT;

--
-- Name: quotations quotations_enquiry_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quotations
    ADD CONSTRAINT quotations_enquiry_id_fkey FOREIGN KEY (enquiry_id) REFERENCES public.enquiries(id) ON DELETE SET NULL;

--
-- Name: quotations quotations_status_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quotations
    ADD CONSTRAINT quotations_status_code_fkey FOREIGN KEY (status_code) REFERENCES public.lk_quotation_status(code) ON DELETE RESTRICT;

--
-- Name: rate_quote_cache rate_quote_cache_enquiry_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rate_quote_cache
    ADD CONSTRAINT rate_quote_cache_enquiry_id_fkey FOREIGN KEY (enquiry_id) REFERENCES public.enquiries(id) ON DELETE SET NULL;

--
-- Name: rate_quote_cache rate_quote_cache_quotation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rate_quote_cache
    ADD CONSTRAINT rate_quote_cache_quotation_id_fkey FOREIGN KEY (quotation_id) REFERENCES public.quotations(id) ON DELETE SET NULL;

--
-- Name: rate_quote_cache rate_quote_cache_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rate_quote_cache
    ADD CONSTRAINT rate_quote_cache_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: shipments shipments_client_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT shipments_client_id_fkey FOREIGN KEY (client_id) REFERENCES public.clients(id) ON DELETE RESTRICT;

--
-- Name: shipments shipments_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT shipments_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.invoices(id) ON DELETE CASCADE;

--
-- Name: shipments shipments_status_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT shipments_status_code_fkey FOREIGN KEY (status_code) REFERENCES public.lk_shipment_tracking_status(code) ON DELETE RESTRICT;

--
-- Name: tenant_identity_providers tenant_identity_providers_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_identity_providers
    ADD CONSTRAINT tenant_identity_providers_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: tenant_location_overrides tenant_location_overrides_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_location_overrides
    ADD CONSTRAINT tenant_location_overrides_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: tenant_modules tenant_modules_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_modules
    ADD CONSTRAINT tenant_modules_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: tenant_onboarding tenant_onboarding_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_onboarding
    ADD CONSTRAINT tenant_onboarding_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: tenant_subscriptions tenant_subscriptions_plan_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_subscriptions
    ADD CONSTRAINT tenant_subscriptions_plan_code_fkey FOREIGN KEY (plan_code) REFERENCES public.plans(code) ON DELETE RESTRICT;

--
-- Name: tenant_subscriptions tenant_subscriptions_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_subscriptions
    ADD CONSTRAINT tenant_subscriptions_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: usage_counters usage_counters_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usage_counters
    ADD CONSTRAINT usage_counters_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: user_mfa_secrets user_mfa_secrets_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_mfa_secrets
    ADD CONSTRAINT user_mfa_secrets_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: user_mfa_secrets user_mfa_secrets_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_mfa_secrets
    ADD CONSTRAINT user_mfa_secrets_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: user_sessions user_sessions_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_sessions
    ADD CONSTRAINT user_sessions_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: user_sessions user_sessions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_sessions
    ADD CONSTRAINT user_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: users users_client_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_client_id_fkey FOREIGN KEY (client_id) REFERENCES public.clients(id) ON DELETE SET NULL;

--
-- Name: users users_role_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_role_fk FOREIGN KEY (role) REFERENCES public.lk_user_role(code) ON DELETE RESTRICT DEFERRABLE;

--
-- Name: webhook_deliveries webhook_deliveries_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.webhook_deliveries
    ADD CONSTRAINT webhook_deliveries_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: webhook_deliveries webhook_deliveries_webhook_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.webhook_deliveries
    ADD CONSTRAINT webhook_deliveries_webhook_id_fkey FOREIGN KEY (webhook_id) REFERENCES public.webhooks(id) ON DELETE CASCADE;

--
-- Name: webhooks webhooks_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.webhooks
    ADD CONSTRAINT webhooks_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

--
-- Name: accounting_remote_ids; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.accounting_remote_ids ENABLE ROW LEVEL SECURITY;

--
-- Name: accounting_remote_ids accounting_remote_ids_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY accounting_remote_ids_tenant_isolation ON public.accounting_remote_ids USING (((current_setting('app.tenant_id'::text, true) = ''::text) OR ((tenant_id)::text = current_setting('app.tenant_id'::text, true))));

--
-- Name: accounting_sync_outbox; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.accounting_sync_outbox ENABLE ROW LEVEL SECURITY;

--
-- Name: accounting_sync_outbox accounting_sync_outbox_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY accounting_sync_outbox_tenant_isolation ON public.accounting_sync_outbox USING (((current_setting('app.tenant_id'::text, true) = ''::text) OR ((tenant_id)::text = current_setting('app.tenant_id'::text, true))));

--
-- Name: accounting_sync_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.accounting_sync_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: accounting_sync_settings accounting_sync_settings_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY accounting_sync_settings_tenant_isolation ON public.accounting_sync_settings USING (((current_setting('app.tenant_id'::text, true) = ''::text) OR ((tenant_id)::text = current_setting('app.tenant_id'::text, true))));

--
-- Name: analytics_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;

--
-- Name: api_keys; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;

--
-- Name: audit_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.audit_events ENABLE ROW LEVEL SECURITY;

--
-- Name: brevo_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.brevo_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: bulk_import_jobs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.bulk_import_jobs ENABLE ROW LEVEL SECURITY;

--
-- Name: clients; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;

--
-- Name: crm_branding_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.crm_branding_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: customs_jobs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.customs_jobs ENABLE ROW LEVEL SECURITY;

--
-- Name: customs_jobs customs_jobs_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY customs_jobs_tenant_isolation ON public.customs_jobs USING (((current_setting('app.tenant_id'::text, true) = ''::text) OR ((tenant_id)::text = current_setting('app.tenant_id'::text, true))));

--
-- Name: customs_partner_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.customs_partner_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: customs_partner_settings customs_partner_settings_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY customs_partner_settings_tenant_isolation ON public.customs_partner_settings USING (((current_setting('app.tenant_id'::text, true) = ''::text) OR ((tenant_id)::text = current_setting('app.tenant_id'::text, true))));

--
-- Name: demo_seed_marker; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.demo_seed_marker ENABLE ROW LEVEL SECURITY;

--
-- Name: doc_extract_jobs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.doc_extract_jobs ENABLE ROW LEVEL SECURITY;

--
-- Name: doc_extract_jobs doc_extract_jobs_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY doc_extract_jobs_tenant_isolation ON public.doc_extract_jobs USING (((current_setting('app.tenant_id'::text, true) = ''::text) OR ((tenant_id)::text = current_setting('app.tenant_id'::text, true))));

--
-- Name: email_templates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.email_templates ENABLE ROW LEVEL SECURITY;

--
-- Name: enquiries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.enquiries ENABLE ROW LEVEL SECURITY;

--
-- Name: enquiry_cargo_lines; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.enquiry_cargo_lines ENABLE ROW LEVEL SECURITY;

--
-- Name: enquiry_drafts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.enquiry_drafts ENABLE ROW LEVEL SECURITY;

--
-- Name: enquiry_line_item_pricing_users; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.enquiry_line_item_pricing_users ENABLE ROW LEVEL SECURITY;

--
-- Name: enquiry_line_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.enquiry_line_items ENABLE ROW LEVEL SECURITY;

--
-- Name: enquiry_pricing_quotes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.enquiry_pricing_quotes ENABLE ROW LEVEL SECURITY;

--
-- Name: enquiry_pricing_users; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.enquiry_pricing_users ENABLE ROW LEVEL SECURITY;

--
-- Name: enquiry_service_tags; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.enquiry_service_tags ENABLE ROW LEVEL SECURITY;

--
-- Name: freight_payment_intents; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.freight_payment_intents ENABLE ROW LEVEL SECURITY;

--
-- Name: freight_payment_intents freight_payment_intents_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY freight_payment_intents_tenant_isolation ON public.freight_payment_intents USING (((current_setting('app.tenant_id'::text, true) = ''::text) OR ((tenant_id)::text = current_setting('app.tenant_id'::text, true))));

--
-- Name: inbound_messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.inbound_messages ENABLE ROW LEVEL SECURITY;

--
-- Name: invites; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.invites ENABLE ROW LEVEL SECURITY;

--
-- Name: invoice_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;

--
-- Name: invoices; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

--
-- Name: notification_outbox; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.notification_outbox ENABLE ROW LEVEL SECURITY;

--
-- Name: notification_outbox notification_outbox_tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY notification_outbox_tenant_isolation ON public.notification_outbox USING (((current_setting('app.tenant_id'::text, true) = ''::text) OR ((tenant_id)::text = current_setting('app.tenant_id'::text, true))));

--
-- Name: nps_responses; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.nps_responses ENABLE ROW LEVEL SECURITY;

--
-- Name: privacy_jobs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.privacy_jobs ENABLE ROW LEVEL SECURITY;

--
-- Name: quotation_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.quotation_items ENABLE ROW LEVEL SECURITY;

--
-- Name: quotations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.quotations ENABLE ROW LEVEL SECURITY;

--
-- Name: shipments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.shipments ENABLE ROW LEVEL SECURITY;

--
-- Name: tenant_identity_providers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tenant_identity_providers ENABLE ROW LEVEL SECURITY;

--
-- Name: analytics_events tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.analytics_events USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL)));

--
-- Name: api_keys tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.api_keys USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL)));

--
-- Name: audit_events tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.audit_events USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR (tenant_id IS NULL)));

--
-- Name: brevo_settings tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.brevo_settings USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR ((tenant_id IS NULL) AND (current_setting('app.tenant_id'::text, true) = '__platform__'::text))));

--
-- Name: bulk_import_jobs tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.bulk_import_jobs USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR ((tenant_id IS NULL) AND (current_setting('app.tenant_id'::text, true) = '__platform__'::text))));

--
-- Name: clients tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.clients USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR ((tenant_id IS NULL) AND (current_setting('app.tenant_id'::text, true) = '__platform__'::text))));

--
-- Name: crm_branding_settings tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.crm_branding_settings USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR ((tenant_id IS NULL) AND (current_setting('app.tenant_id'::text, true) = '__platform__'::text))));

--
-- Name: demo_seed_marker tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.demo_seed_marker USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR ((tenant_id IS NULL) AND (current_setting('app.tenant_id'::text, true) = '__platform__'::text))));

--
-- Name: email_templates tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.email_templates USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR ((tenant_id IS NULL) AND (current_setting('app.tenant_id'::text, true) = '__platform__'::text))));

--
-- Name: enquiries tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.enquiries USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR ((tenant_id IS NULL) AND (current_setting('app.tenant_id'::text, true) = '__platform__'::text))));

--
-- Name: enquiry_cargo_lines tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.enquiry_cargo_lines USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR ((tenant_id IS NULL) AND (current_setting('app.tenant_id'::text, true) = '__platform__'::text))));

--
-- Name: enquiry_drafts tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.enquiry_drafts USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL)));

--
-- Name: enquiry_line_item_pricing_users tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.enquiry_line_item_pricing_users USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR ((tenant_id IS NULL) AND (current_setting('app.tenant_id'::text, true) = '__platform__'::text))));

--
-- Name: enquiry_line_items tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.enquiry_line_items USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR ((tenant_id IS NULL) AND (current_setting('app.tenant_id'::text, true) = '__platform__'::text))));

--
-- Name: enquiry_pricing_quotes tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.enquiry_pricing_quotes USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR ((tenant_id IS NULL) AND (current_setting('app.tenant_id'::text, true) = '__platform__'::text))));

--
-- Name: enquiry_pricing_users tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.enquiry_pricing_users USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR ((tenant_id IS NULL) AND (current_setting('app.tenant_id'::text, true) = '__platform__'::text))));

--
-- Name: enquiry_service_tags tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.enquiry_service_tags USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR ((tenant_id IS NULL) AND (current_setting('app.tenant_id'::text, true) = '__platform__'::text))));

--
-- Name: inbound_messages tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.inbound_messages USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL)));

--
-- Name: invites tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.invites USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL)));

--
-- Name: invoice_items tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.invoice_items USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR ((tenant_id IS NULL) AND (current_setting('app.tenant_id'::text, true) = '__platform__'::text))));

--
-- Name: invoices tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.invoices USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR ((tenant_id IS NULL) AND (current_setting('app.tenant_id'::text, true) = '__platform__'::text))));

--
-- Name: nps_responses tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.nps_responses USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL)));

--
-- Name: privacy_jobs tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.privacy_jobs USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL)));

--
-- Name: quotation_items tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.quotation_items USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR ((tenant_id IS NULL) AND (current_setting('app.tenant_id'::text, true) = '__platform__'::text))));

--
-- Name: quotations tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.quotations USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR ((tenant_id IS NULL) AND (current_setting('app.tenant_id'::text, true) = '__platform__'::text))));

--
-- Name: shipments tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.shipments USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR ((tenant_id IS NULL) AND (current_setting('app.tenant_id'::text, true) = '__platform__'::text))));

--
-- Name: tenant_identity_providers tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.tenant_identity_providers USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL)));

--
-- Name: tenant_modules tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.tenant_modules USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR (current_setting('app.tenant_id'::text, true) = '__platform__'::text))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR (current_setting('app.tenant_id'::text, true) = '__platform__'::text)));

--
-- Name: tenant_onboarding tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.tenant_onboarding USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL)));

--
-- Name: tenant_subscriptions tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.tenant_subscriptions USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL)));

--
-- Name: ui_settings tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.ui_settings USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL) OR ((tenant_id IS NULL) AND (current_setting('app.tenant_id'::text, true) = '__platform__'::text))));

--
-- Name: usage_counters tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.usage_counters USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL)));

--
-- Name: user_mfa_secrets tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.user_mfa_secrets USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL)));

--
-- Name: user_sessions tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.user_sessions USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL)));

--
-- Name: users tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.users USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR ((current_setting('app.tenant_id'::text, true) = '__platform__'::text) AND ((is_platform_admin = true) OR (tenant_id IS NULL))) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR ((current_setting('app.tenant_id'::text, true) = '__platform__'::text) AND ((is_platform_admin = true) OR (tenant_id IS NULL))) OR (current_setting('app.tenant_id'::text, true) = ''::text) OR (current_setting('app.tenant_id'::text, true) IS NULL)));

--
-- Name: webhook_deliveries tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.webhook_deliveries USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL)));

--
-- Name: webhooks tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.webhooks USING ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL))) WITH CHECK ((((tenant_id)::text = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.tenant_id'::text, true) = ANY (ARRAY[''::text, '__platform__'::text])) OR (current_setting('app.tenant_id'::text, true) IS NULL)));

--
-- Name: tenant_modules; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tenant_modules ENABLE ROW LEVEL SECURITY;

--
-- Name: tenant_onboarding; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tenant_onboarding ENABLE ROW LEVEL SECURITY;

--
-- Name: tenant_subscriptions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tenant_subscriptions ENABLE ROW LEVEL SECURITY;

--
-- Name: ui_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ui_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: usage_counters; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.usage_counters ENABLE ROW LEVEL SECURITY;

--
-- Name: user_mfa_secrets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_mfa_secrets ENABLE ROW LEVEL SECURITY;

--
-- Name: user_sessions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: users; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

--
-- Name: webhook_deliveries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.webhook_deliveries ENABLE ROW LEVEL SECURITY;

--
-- Name: webhooks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.webhooks ENABLE ROW LEVEL SECURITY;

--
--

--
--

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Data for Name: lk_air_awb_type; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_air_awb_type (code, label, sort_order) VALUES ('house', 'House', 10);
INSERT INTO public.lk_air_awb_type (code, label, sort_order) VALUES ('master', 'Master', 20);

--
-- Data for Name: lk_cargo_category; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_cargo_category (code, label, sort_order) VALUES ('general', 'General', 10);
INSERT INTO public.lk_cargo_category (code, label, sort_order) VALUES ('fragile', 'Fragile', 20);
INSERT INTO public.lk_cargo_category (code, label, sort_order) VALUES ('perishable', 'Perishable', 30);
INSERT INTO public.lk_cargo_category (code, label, sort_order) VALUES ('dangerous', 'Dangerous', 40);

--
-- Data for Name: lk_country; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_country (code, label, sort_order) VALUES ('IN', 'India', 10);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('US', 'United States', 20);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('SG', 'Singapore', 30);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('AE', 'United Arab Emirates', 40);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('CN', 'China', 50);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('HK', 'Hong Kong', 60);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('TW', 'Taiwan', 70);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('GB', 'United Kingdom', 80);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('DE', 'Germany', 90);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('NL', 'Netherlands', 100);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('BE', 'Belgium', 110);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('FR', 'France', 120);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('IT', 'Italy', 130);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('ES', 'Spain', 140);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('PT', 'Portugal', 150);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('PL', 'Poland', 160);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('MY', 'Malaysia', 170);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('TH', 'Thailand', 180);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('VN', 'Vietnam', 190);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('ID', 'Indonesia', 200);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('PH', 'Philippines', 210);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('JP', 'Japan', 220);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('KR', 'South Korea', 230);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('AU', 'Australia', 240);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('NZ', 'New Zealand', 250);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('CA', 'Canada', 260);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('MX', 'Mexico', 270);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('BR', 'Brazil', 271);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('ZA', 'South Africa', 290);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('SA', 'Saudi Arabia', 300);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('QA', 'Qatar', 310);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('KW', 'Kuwait', 320);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('OM', 'Oman', 330);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('BH', 'Bahrain', 340);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('BD', 'Bangladesh', 350);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('LK', 'Sri Lanka', 360);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('PK', 'Pakistan', 370);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('EG', 'Egypt', 380);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('TR', 'Turkey', 390);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('DK', 'Denmark', 400);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('SE', 'Sweden', 410);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('NO', 'Norway', 420);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('FI', 'Finland', 430);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('CH', 'Switzerland', 440);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('AT', 'Austria', 450);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('IE', 'Ireland', 460);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('GR', 'Greece', 470);
INSERT INTO public.lk_country (code, label, sort_order) VALUES ('RU', 'Russia', 480);

--
-- Data for Name: lk_currency; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_currency (code, label, sort_order) VALUES ('USD', 'US Dollar', 10);
INSERT INTO public.lk_currency (code, label, sort_order) VALUES ('EUR', 'Euro', 20);
INSERT INTO public.lk_currency (code, label, sort_order) VALUES ('GBP', 'British Pound', 30);
INSERT INTO public.lk_currency (code, label, sort_order) VALUES ('INR', 'Indian Rupee', 40);
INSERT INTO public.lk_currency (code, label, sort_order) VALUES ('AED', 'UAE Dirham', 50);
INSERT INTO public.lk_currency (code, label, sort_order) VALUES ('SGD', 'Singapore Dollar', 60);
INSERT INTO public.lk_currency (code, label, sort_order) VALUES ('CNY', 'Chinese Yuan', 70);
INSERT INTO public.lk_currency (code, label, sort_order) VALUES ('JPY', 'Japanese Yen', 80);
INSERT INTO public.lk_currency (code, label, sort_order) VALUES ('AUD', 'Australian Dollar', 90);
INSERT INTO public.lk_currency (code, label, sort_order) VALUES ('CAD', 'Canadian Dollar', 100);

--
-- Data for Name: lk_customer_type; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_customer_type (code, label, sort_order) VALUES ('shipper', 'Shipper', 10);
INSERT INTO public.lk_customer_type (code, label, sort_order) VALUES ('consignee', 'Consignee', 20);
INSERT INTO public.lk_customer_type (code, label, sort_order) VALUES ('agent', 'Agent', 30);

--
-- Data for Name: lk_email_template_category; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_email_template_category (code, label, sort_order) VALUES ('client_email', 'Client email', 10);
INSERT INTO public.lk_email_template_category (code, label, sort_order) VALUES ('internal_email', 'Internal email', 20);
INSERT INTO public.lk_email_template_category (code, label, sort_order) VALUES ('enquiry', 'Enquiries', 30);
INSERT INTO public.lk_email_template_category (code, label, sort_order) VALUES ('quotation', 'Quotations', 40);
INSERT INTO public.lk_email_template_category (code, label, sort_order) VALUES ('invoice', 'Invoices', 45);
INSERT INTO public.lk_email_template_category (code, label, sort_order) VALUES ('report', 'Reports', 50);

--
-- Data for Name: lk_enquiry_source; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_enquiry_source (code, label, sort_order) VALUES ('website', 'Website', 10);
INSERT INTO public.lk_enquiry_source (code, label, sort_order) VALUES ('call', 'Call', 20);
INSERT INTO public.lk_enquiry_source (code, label, sort_order) VALUES ('email', 'Email', 30);
INSERT INTO public.lk_enquiry_source (code, label, sort_order) VALUES ('referral', 'Referral', 40);
INSERT INTO public.lk_enquiry_source (code, label, sort_order) VALUES ('quick_bot', 'Quick enquiry bot', 5);
INSERT INTO public.lk_enquiry_source (code, label, sort_order) VALUES ('other', 'Other', 50);

--
-- Data for Name: lk_enquiry_status; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_enquiry_status (code, label, sort_order) VALUES ('New', 'New', 10);
INSERT INTO public.lk_enquiry_status (code, label, sort_order) VALUES ('In Progress', 'In Progress', 20);
INSERT INTO public.lk_enquiry_status (code, label, sort_order) VALUES ('Quoted', 'Quoted', 30);
INSERT INTO public.lk_enquiry_status (code, label, sort_order) VALUES ('Closed', 'Closed', 40);

--
-- Data for Name: lk_incoterm; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_incoterm (code, label, sort_order) VALUES ('EXW', 'EXW', 10);
INSERT INTO public.lk_incoterm (code, label, sort_order) VALUES ('FCA', 'FCA', 20);
INSERT INTO public.lk_incoterm (code, label, sort_order) VALUES ('CPT', 'CPT', 30);
INSERT INTO public.lk_incoterm (code, label, sort_order) VALUES ('CIP', 'CIP', 40);
INSERT INTO public.lk_incoterm (code, label, sort_order) VALUES ('DAP', 'DAP', 50);
INSERT INTO public.lk_incoterm (code, label, sort_order) VALUES ('DPU', 'DPU', 60);
INSERT INTO public.lk_incoterm (code, label, sort_order) VALUES ('DDP', 'DDP', 70);
INSERT INTO public.lk_incoterm (code, label, sort_order) VALUES ('FAS', 'FAS', 80);
INSERT INTO public.lk_incoterm (code, label, sort_order) VALUES ('FOB', 'FOB', 90);
INSERT INTO public.lk_incoterm (code, label, sort_order) VALUES ('CFR', 'CFR', 100);
INSERT INTO public.lk_incoterm (code, label, sort_order) VALUES ('CIF', 'CIF', 110);

--
-- Data for Name: lk_invoice_payment_status; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_invoice_payment_status (code, label, sort_order) VALUES ('Pending', 'Pending', 10);
INSERT INTO public.lk_invoice_payment_status (code, label, sort_order) VALUES ('Paid', 'Paid', 20);
INSERT INTO public.lk_invoice_payment_status (code, label, sort_order) VALUES ('Overdue', 'Overdue', 30);

--
-- Data for Name: lk_service_type; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_service_type (code, label, sort_order) VALUES ('air', 'Air', 10);
INSERT INTO public.lk_service_type (code, label, sort_order) VALUES ('sea', 'Sea', 20);
INSERT INTO public.lk_service_type (code, label, sort_order) VALUES ('road', 'Road', 30);
INSERT INTO public.lk_service_type (code, label, sort_order) VALUES ('multimodal', 'Multimodal', 40);

--
-- Data for Name: lk_mode_type; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_mode_type (code, label, service_type_code, sort_order) VALUES ('FCL', 'FCL', 'sea', 10);
INSERT INTO public.lk_mode_type (code, label, service_type_code, sort_order) VALUES ('LCL', 'LCL', 'sea', 20);
INSERT INTO public.lk_mode_type (code, label, service_type_code, sort_order) VALUES ('Break-bulk', 'Break-bulk', 'sea', 30);
INSERT INTO public.lk_mode_type (code, label, service_type_code, sort_order) VALUES ('FTL', 'FTL', 'road', 40);
INSERT INTO public.lk_mode_type (code, label, service_type_code, sort_order) VALUES ('LTL', 'LTL', 'road', 50);
INSERT INTO public.lk_mode_type (code, label, service_type_code, sort_order) VALUES ('Standard', 'Standard', 'air', 60);
INSERT INTO public.lk_mode_type (code, label, service_type_code, sort_order) VALUES ('Express', 'Express', 'air', 70);
INSERT INTO public.lk_mode_type (code, label, service_type_code, sort_order) VALUES ('Charter', 'Charter', 'air', 80);

--
-- Data for Name: lk_packaging_type; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_packaging_type (code, label, sort_order) VALUES ('pallets', 'Pallets', 10);
INSERT INTO public.lk_packaging_type (code, label, sort_order) VALUES ('cartons', 'Cartons', 20);
INSERT INTO public.lk_packaging_type (code, label, sort_order) VALUES ('sacks', 'Sacks', 25);
INSERT INTO public.lk_packaging_type (code, label, sort_order) VALUES ('drums', 'Drums', 30);
INSERT INTO public.lk_packaging_type (code, label, sort_order) VALUES ('loose', 'Loose', 40);

--
-- Data for Name: lk_payment_collect_mode; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_payment_collect_mode (code, label, sort_order) VALUES ('prepaid', 'Prepaid', 10);
INSERT INTO public.lk_payment_collect_mode (code, label, sort_order) VALUES ('collect', 'Collect', 20);

--
-- Data for Name: lk_pickup_delivery_type; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_pickup_delivery_type (code, label, sort_order) VALUES ('door', 'Door', 10);
INSERT INTO public.lk_pickup_delivery_type (code, label, sort_order) VALUES ('port', 'Port', 20);

--
-- Data for Name: lk_priority; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_priority (code, label, sort_order) VALUES ('Low', 'Low', 10);
INSERT INTO public.lk_priority (code, label, sort_order) VALUES ('Normal', 'Normal', 20);
INSERT INTO public.lk_priority (code, label, sort_order) VALUES ('High', 'High', 30);
INSERT INTO public.lk_priority (code, label, sort_order) VALUES ('Critical', 'Critical', 40);
INSERT INTO public.lk_priority (code, label, sort_order) VALUES ('Urgent', 'Urgent', 50);

--
-- Data for Name: lk_quotation_status; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_quotation_status (code, label, sort_order) VALUES ('Draft', 'Draft', 10);
INSERT INTO public.lk_quotation_status (code, label, sort_order) VALUES ('Sent', 'Sent', 20);
INSERT INTO public.lk_quotation_status (code, label, sort_order) VALUES ('Accepted', 'Accepted', 30);
INSERT INTO public.lk_quotation_status (code, label, sort_order) VALUES ('Rejected', 'Rejected', 40);

--
-- Data for Name: lk_sea_container_type; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('10GP', '10'' General Purpose (Dry)', 10);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('20GP', '20'' General Purpose (Dry) — 20DC / 22G1', 20);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('40GP', '40'' General Purpose (Dry) — 40DC / 42G1', 30);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('40HC', '40'' High Cube (Dry) — 45G1', 40);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('45HC', '45'' High Cube (Dry)', 50);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('53GP', '53'' General Purpose (Dry, US domestic)', 60);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('20HC', '20'' High Cube (Dry)', 70);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('20RF', '20'' Reefer — 22R1', 80);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('40RF', '40'' Reefer — 42R1', 90);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('40HCRF', '40'' High Cube Reefer — 45R1', 100);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('20OT', '20'' Open Top', 110);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('40OT', '40'' Open Top', 120);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('20FR', '20'' Flat Rack (collapsible ends)', 130);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('40FR', '40'' Flat Rack (collapsible ends)', 140);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('20PL', '20'' Platform', 150);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('40PL', '40'' Platform', 160);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('20TK', '20'' Tank (liquid bulk)', 170);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('40TK', '40'' Tank (liquid bulk)', 180);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('ISO20', '20'' ISO Tank (hazardous / food-grade)', 190);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('20HH', '20'' Half Height (bulk, heavy ore)', 200);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('40HH', '40'' Half Height', 210);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('20BK', '20'' Bulk (dry bulk)', 220);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('40BK', '40'' Bulk (dry bulk)', 230);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('20GOH', '20'' Garment on Hanger', 240);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('40GOH', '40'' Garment on Hanger', 250);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('40OS', '40'' Open Side', 260);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('20SD', '20'' Side Door', 270);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('40SD', '40'' Side Door', 280);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('20RE', '20'' Reefer (alt code)', 290);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('40RE', '40'' Reefer (alt code)', 300);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('45GP', '45'' General Purpose (Dry)', 310);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('20DV', '20'' Dry Van (same as 20GP)', 320);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('40DV', '40'' Dry Van (same as 40GP)', 330);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('40NOR', '40'' Non-operating Reefer (insulated)', 340);
INSERT INTO public.lk_sea_container_type (code, label, sort_order) VALUES ('OTHER', 'Other (describe in special instructions)', 350);

--
-- Data for Name: lk_shipment_tracking_status; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_shipment_tracking_status (code, label, sort_order) VALUES ('to_be_picked_up', 'To be picked up', 10);
INSERT INTO public.lk_shipment_tracking_status (code, label, sort_order) VALUES ('loaded', 'Loaded', 20);
INSERT INTO public.lk_shipment_tracking_status (code, label, sort_order) VALUES ('in_transit', 'In transit', 30);
INSERT INTO public.lk_shipment_tracking_status (code, label, sort_order) VALUES ('delivered', 'Delivered', 40);
INSERT INTO public.lk_shipment_tracking_status (code, label, sort_order) VALUES ('delayed', 'Delayed', 50);

--
-- Data for Name: lk_shipment_type; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_shipment_type (code, label, sort_order) VALUES ('import', 'Import', 10);
INSERT INTO public.lk_shipment_type (code, label, sort_order) VALUES ('export', 'Export', 20);
INSERT INTO public.lk_shipment_type (code, label, sort_order) VALUES ('domestic', 'Domestic', 30);

--
-- Data for Name: lk_user_role; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.lk_user_role (code, label, sort_order) VALUES ('admin', 'Admin', 10);
INSERT INTO public.lk_user_role (code, label, sort_order) VALUES ('sales', 'Sales', 20);
INSERT INTO public.lk_user_role (code, label, sort_order) VALUES ('pricing', 'Pricing', 30);
INSERT INTO public.lk_user_role (code, label, sort_order) VALUES ('boss', 'Management', 40);
INSERT INTO public.lk_user_role (code, label, sort_order) VALUES ('client_portal', 'Client portal', 50);

--
--

COMMIT;
