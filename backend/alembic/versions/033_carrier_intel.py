"""Carrier intel: shipment visibility columns + subscriptions / rate cache / bookings

Revision ID: 033_carrier_intel
Revises: 032_appearance_settings
Create Date: 2026-07-30
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "033_carrier_intel"
down_revision = "032_appearance_settings"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("shipments", sa.Column("carrier_code", sa.String(length=32), nullable=True))
    op.add_column("shipments", sa.Column("tracking_number", sa.String(length=128), nullable=True))
    op.add_column("shipments", sa.Column("container_id", sa.String(length=32), nullable=True))
    op.add_column("shipments", sa.Column("bill_of_lading", sa.String(length=64), nullable=True))
    op.add_column("shipments", sa.Column("awb_number", sa.String(length=32), nullable=True))
    op.add_column("shipments", sa.Column("vessel_imo", sa.String(length=16), nullable=True))
    op.add_column("shipments", sa.Column("vessel_mmsi", sa.String(length=16), nullable=True))
    op.add_column("shipments", sa.Column("vessel_name", sa.String(length=128), nullable=True))
    op.add_column("shipments", sa.Column("flight_iata", sa.String(length=16), nullable=True))
    op.add_column("shipments", sa.Column("flight_number", sa.String(length=16), nullable=True))
    op.add_column("shipments", sa.Column("dep_iata", sa.String(length=8), nullable=True))
    op.add_column("shipments", sa.Column("arr_iata", sa.String(length=8), nullable=True))
    op.add_column("shipments", sa.Column("last_lat", sa.Numeric(precision=11, scale=7), nullable=True))
    op.add_column("shipments", sa.Column("last_lon", sa.Numeric(precision=11, scale=7), nullable=True))
    op.add_column("shipments", sa.Column("last_position_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("shipments", sa.Column("vizion_reference_id", sa.String(length=128), nullable=True))
    op.add_column("shipments", sa.Column("external_provider", sa.String(length=32), nullable=True))

    op.create_index("ix_shipments_carrier_code", "shipments", ["carrier_code"])
    op.create_index("ix_shipments_container_id", "shipments", ["container_id"])
    op.create_index("ix_shipments_awb_number", "shipments", ["awb_number"])
    op.create_index("ix_shipments_vessel_imo", "shipments", ["vessel_imo"])
    op.create_index("ix_shipments_flight_iata", "shipments", ["flight_iata"])
    op.create_index("ix_shipments_vizion_reference_id", "shipments", ["vizion_reference_id"])
    op.create_index("ix_shipments_external_provider", "shipments", ["external_provider"])

    json_type = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")

    op.create_table(
        "carrier_tracking_subscriptions",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("tenant_id", sa.String(length=64), nullable=False),
        sa.Column("shipment_id", sa.String(length=64), nullable=False),
        sa.Column("provider", sa.String(length=32), nullable=False),
        sa.Column("external_ref", sa.String(length=128), nullable=False),
        sa.Column("container_id", sa.String(length=32), nullable=True),
        sa.Column("bill_of_lading", sa.String(length=64), nullable=True),
        sa.Column("awb_number", sa.String(length=32), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="active"),
        sa.Column("last_event_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_payload", json_type, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["shipment_id"], ["shipments.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("tenant_id", "provider", "external_ref", name="uq_carrier_sub_ext"),
    )
    op.create_index("ix_carrier_tracking_subscriptions_tenant_id", "carrier_tracking_subscriptions", ["tenant_id"])
    op.create_index("ix_carrier_tracking_subscriptions_shipment_id", "carrier_tracking_subscriptions", ["shipment_id"])
    op.create_index("ix_carrier_tracking_subscriptions_provider", "carrier_tracking_subscriptions", ["provider"])
    op.create_index("ix_carrier_tracking_subscriptions_external_ref", "carrier_tracking_subscriptions", ["external_ref"])

    op.create_table(
        "rate_quote_cache",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("tenant_id", sa.String(length=64), nullable=False),
        sa.Column("provider", sa.String(length=32), nullable=False),
        sa.Column("enquiry_id", sa.String(length=64), nullable=True),
        sa.Column("quotation_id", sa.String(length=64), nullable=True),
        sa.Column("request_hash", sa.String(length=64), nullable=False),
        sa.Column("request_json", json_type, nullable=True),
        sa.Column("response_json", json_type, nullable=True),
        sa.Column("quotes_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["enquiry_id"], ["enquiries.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["quotation_id"], ["quotations.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_rate_quote_cache_tenant_id", "rate_quote_cache", ["tenant_id"])
    op.create_index("ix_rate_quote_cache_provider", "rate_quote_cache", ["provider"])
    op.create_index("ix_rate_quote_cache_enquiry_id", "rate_quote_cache", ["enquiry_id"])
    op.create_index("ix_rate_quote_cache_request_hash", "rate_quote_cache", ["request_hash"])
    op.create_index("ix_rate_quote_cache_expires_at", "rate_quote_cache", ["expires_at"])

    op.create_table(
        "provider_usage_logs",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("tenant_id", sa.String(length=64), nullable=False),
        sa.Column("provider", sa.String(length=32), nullable=False),
        sa.Column("operation", sa.String(length=64), nullable=False),
        sa.Column("units", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("shipment_id", sa.String(length=64), nullable=True),
        sa.Column("enquiry_id", sa.String(length=64), nullable=True),
        sa.Column("meta_json", json_type, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_provider_usage_logs_tenant_id", "provider_usage_logs", ["tenant_id"])
    op.create_index("ix_provider_usage_logs_provider", "provider_usage_logs", ["provider"])
    op.create_index("ix_provider_usage_logs_shipment_id", "provider_usage_logs", ["shipment_id"])
    op.create_index("ix_provider_usage_logs_created_at", "provider_usage_logs", ["created_at"])

    op.create_table(
        "external_bookings",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("tenant_id", sa.String(length=64), nullable=False),
        sa.Column("provider", sa.String(length=32), nullable=False),
        sa.Column("enquiry_id", sa.String(length=64), nullable=True),
        sa.Column("quotation_id", sa.String(length=64), nullable=True),
        sa.Column("shipment_id", sa.String(length=64), nullable=True),
        sa.Column("external_booking_id", sa.String(length=128), nullable=True),
        sa.Column("awb_number", sa.String(length=32), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="requested"),
        sa.Column("requested_by_user_id", sa.String(length=64), nullable=True),
        sa.Column("request_json", json_type, nullable=True),
        sa.Column("response_json", json_type, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["enquiry_id"], ["enquiries.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["quotation_id"], ["quotations.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["shipment_id"], ["shipments.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_external_bookings_tenant_id", "external_bookings", ["tenant_id"])
    op.create_index("ix_external_bookings_provider", "external_bookings", ["provider"])
    op.create_index("ix_external_bookings_enquiry_id", "external_bookings", ["enquiry_id"])
    op.create_index("ix_external_bookings_shipment_id", "external_bookings", ["shipment_id"])


def downgrade() -> None:
    op.drop_table("external_bookings")
    op.drop_table("provider_usage_logs")
    op.drop_table("rate_quote_cache")
    op.drop_table("carrier_tracking_subscriptions")

    for idx in (
        "ix_shipments_external_provider",
        "ix_shipments_vizion_reference_id",
        "ix_shipments_flight_iata",
        "ix_shipments_vessel_imo",
        "ix_shipments_awb_number",
        "ix_shipments_container_id",
        "ix_shipments_carrier_code",
    ):
        op.drop_index(idx, table_name="shipments")

    for col in (
        "external_provider",
        "vizion_reference_id",
        "last_position_at",
        "last_lon",
        "last_lat",
        "arr_iata",
        "dep_iata",
        "flight_number",
        "flight_iata",
        "vessel_name",
        "vessel_mmsi",
        "vessel_imo",
        "awb_number",
        "bill_of_lading",
        "container_id",
        "tracking_number",
        "carrier_code",
    ):
        op.drop_column("shipments", col)
