"""Lookup tables for canonical enum values referenced by FK across the schema."""
from __future__ import annotations

from sqlalchemy import ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class _LookupBase(Base):
    __abstract__ = True

    code: Mapped[str] = mapped_column(String(64), primary_key=True)
    label: Mapped[str] = mapped_column(String(255), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")


class LkServiceType(_LookupBase):
    __tablename__ = "lk_service_type"


class LkShipmentType(_LookupBase):
    __tablename__ = "lk_shipment_type"


class LkCustomerType(_LookupBase):
    __tablename__ = "lk_customer_type"


class LkPickupDeliveryType(_LookupBase):
    __tablename__ = "lk_pickup_delivery_type"


class LkCargoCategory(_LookupBase):
    __tablename__ = "lk_cargo_category"


class LkPackagingType(_LookupBase):
    __tablename__ = "lk_packaging_type"


class LkEnquiryStatus(_LookupBase):
    __tablename__ = "lk_enquiry_status"


class LkQuotationStatus(_LookupBase):
    __tablename__ = "lk_quotation_status"


class LkInvoicePaymentStatus(_LookupBase):
    __tablename__ = "lk_invoice_payment_status"


class LkPriority(_LookupBase):
    __tablename__ = "lk_priority"


class LkEnquirySource(_LookupBase):
    __tablename__ = "lk_enquiry_source"


class LkIncoterm(_LookupBase):
    __tablename__ = "lk_incoterm"


class LkSeaContainerType(_LookupBase):
    __tablename__ = "lk_sea_container_type"


class LkCurrency(_LookupBase):
    __tablename__ = "lk_currency"


class LkCountry(_LookupBase):
    __tablename__ = "lk_country"


class LkPaymentCollectMode(_LookupBase):
    __tablename__ = "lk_payment_collect_mode"


class LkAirAwbType(_LookupBase):
    __tablename__ = "lk_air_awb_type"


class LkEmailTemplateCategory(_LookupBase):
    __tablename__ = "lk_email_template_category"


class LkUserRole(_LookupBase):
    __tablename__ = "lk_user_role"


class LkShipmentTrackingStatus(_LookupBase):
    __tablename__ = "lk_shipment_tracking_status"


class LkModeType(Base):
    """Mode types are scoped (loosely) to a service type."""

    __tablename__ = "lk_mode_type"

    code: Mapped[str] = mapped_column(String(64), primary_key=True)
    label: Mapped[str] = mapped_column(String(255), nullable=False)
    service_type_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_service_type.code", ondelete="RESTRICT"), nullable=True
    )
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
