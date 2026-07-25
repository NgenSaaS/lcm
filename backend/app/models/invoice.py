"""Normalized ``invoices`` table plus ``invoice_items`` child rows."""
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


class Invoice(Base):
    __tablename__ = "invoices"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    tenant_id: Mapped[str] = TenantIdColumn()
    invoice_id: Mapped[str | None] = mapped_column(Text, nullable=True)

    client_id: Mapped[str | None] = mapped_column(
        ForeignKey("clients.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    # Display ``quoteId`` as stored on the frontend — usually the human-friendly code, not a Quotation row id.
    quote_id_text: Mapped[str | None] = mapped_column(Text, nullable=True)

    billing_address: Mapped[str | None] = mapped_column(Text, nullable=True)

    total_amount: Mapped[float | None] = mapped_column(Numeric(14, 2), nullable=True)
    paid_amount: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False, server_default="0")
    due_amount: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False, server_default="0")

    payment_status_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_invoice_payment_status.code", ondelete="RESTRICT"), nullable=True
    )
    payment_method: Mapped[str | None] = mapped_column(Text, nullable=True)
    currency_code: Mapped[str | None] = mapped_column(
        ForeignKey("lk_currency.code", ondelete="RESTRICT"), nullable=True
    )

    due_date: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    items: Mapped[list["InvoiceItem"]] = relationship(
        back_populates="invoice", cascade="all, delete-orphan", order_by="InvoiceItem.position"
    )


class InvoiceItem(Base):
    __tablename__ = "invoice_items"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    tenant_id: Mapped[str] = TenantIdColumn()
    invoice_id: Mapped[str] = mapped_column(
        ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False, index=True
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    name: Mapped[str] = mapped_column(Text, nullable=False)
    quantity: Mapped[float] = mapped_column(Numeric(14, 3), nullable=False, server_default="1")
    price: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False, server_default="0")
    tax_percent: Mapped[float] = mapped_column(Numeric(7, 3), nullable=False, server_default="0")

    invoice: Mapped["Invoice"] = relationship(back_populates="items")
