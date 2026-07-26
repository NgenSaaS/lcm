from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.mixins import TenantIdColumn


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        UniqueConstraint("tenant_id", "email", name="uq_users_tenant_email"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    #: Customer workspace or the reserved platform-management workspace.
    #: NULL remains valid for legacy platform-only operators.
    tenant_id: Mapped[str | None] = TenantIdColumn(nullable=True, ondelete="CASCADE")
    email: Mapped[str] = mapped_column(String(255), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(255), default="")
    role: Mapped[str] = mapped_column(
        ForeignKey("lk_user_role.code", ondelete="RESTRICT"),
        default="sales",
        nullable=False,
    )
    #: Admin-only within a tenant: grants access to Settings (boss always has settings access).
    is_super_user: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    #: LCM platform operator — manages all tenants from the control plane.
    is_platform_admin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    avatar_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    hashed_password: Mapped[str | None] = mapped_column(Text, nullable=True)
    must_change_password: Mapped[bool] = mapped_column(default=False, nullable=False)
    password_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    #: Set for ``client_portal`` users — links login to CRM :class:`Client`.
    client_id: Mapped[str | None] = mapped_column(
        ForeignKey("clients.id", ondelete="SET NULL"), nullable=True, index=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
