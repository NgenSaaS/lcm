"""Normalized ``quotations`` table plus ``quotation_items`` child rows."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import (
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.models.mixins import TenantIdColumn


class Quotation(Base):
    __tablename__ = "quotations"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    tenant_id: Mapped[str] = TenantIdColumn()
    quote_id: Mapped[str | None] = mapped_column(Text, nullable=True)

    client_id: Mapped[str | None] = mapped_column(
        ForeignKey("clients.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    enquiry_id: Mapped[str | None] = mapped_column(
        ForeignKey("enquiries.id", ondelete="SET NULL"), nullable=True, index=True
    )

    status_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_quotation_status.code", ondelete="RESTRICT"), nullable=True, index=True
    )
    currency_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_currency.code", ondelete="RESTRICT"), nullable=True
    )

    discount: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False, server_default="0")
    subtotal: Mapped[float | None] = mapped_column(Numeric(14, 2), nullable=True)
    tax_total: Mapped[float | None] = mapped_column(Numeric(14, 2), nullable=True)
    total: Mapped[float | None] = mapped_column(Numeric(14, 2), nullable=True)
    final_amount: Mapped[float | None] = mapped_column(Numeric(14, 2), nullable=True)

    client_response_token: Mapped[str | None] = mapped_column(Text, nullable=True)
    client_responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    client_response_action: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    items: Mapped[list["QuotationItem"]] = relationship(
        back_populates="quotation", cascade="all, delete-orphan", order_by="QuotationItem.position"
    )


class QuotationItem(Base):
    __tablename__ = "quotation_items"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    tenant_id: Mapped[str] = TenantIdColumn()
    quotation_id: Mapped[str] = mapped_column(
        ForeignKey("quotations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    name: Mapped[str] = mapped_column(Text, nullable=False)
    quantity: Mapped[float] = mapped_column(Numeric(14, 3), nullable=False, server_default="1")
    price: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False, server_default="0")
    tax_percent: Mapped[float] = mapped_column(Numeric(7, 3), nullable=False, server_default="0")

    quotation: Mapped["Quotation"] = relationship(back_populates="items")
