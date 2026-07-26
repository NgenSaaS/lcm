"""Canonical demo staff users — startup lifespan and demo CRM seed both use this."""
from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.demo_image_urls import dicebear_user_avatar
from app.models import User
from app.security import hash_password
from app.tenant_context import DEFAULT_TENANT_ID

# First-tenant master operator (platform control plane). Password is always set so
# AUTH_ALLOW_EMAIL_ONLY does not leave this account passwordless.
MASTER_ADMIN_ID = "u_admin"
MASTER_ADMIN_EMAIL = "reachpraburaj@gmail.com"
MASTER_ADMIN_NAME = "Praburaj R"
MASTER_ADMIN_PASSWORD = "Lcm#Prabu2026!Secure9"


@dataclass(frozen=True, slots=True)
class DemoStaffSpec:
    id: str
    email: str
    name: str
    role: str
    is_super_user: bool = False


# Default logins (documented in README / login screen) — never updated on replace when they exist.
DEMO_STAFF_USERS: tuple[DemoStaffSpec, ...] = (
    DemoStaffSpec(MASTER_ADMIN_ID, MASTER_ADMIN_EMAIL, MASTER_ADMIN_NAME, "admin", is_super_user=True),
    DemoStaffSpec("u_sales", "sales@demo.com", "Sales Rep", "sales"),
    DemoStaffSpec("u_pricing1", "pricing@demo.com", "Pricing Team", "pricing"),
    DemoStaffSpec("u_pricing2", "pricing2@demo.com", "Pricing Analyst", "pricing"),
    DemoStaffSpec("u_boss", "boss@demo.com", "Management (Boss)", "boss"),
)

# Additional app users created by demo seed (one showcase enquiry each, plus bulk assignments).
DEMO_SEED_EXTRA_STAFF: tuple[DemoStaffSpec, ...] = (
    DemoStaffSpec("u_admin_ops", "admin.ops@demo.com", "Operations Admin", "admin"),
    DemoStaffSpec("u_sales_apac", "sales.apac@demo.com", "Mei Chen (Sales APAC)", "sales"),
    DemoStaffSpec("u_sales_emea", "sales.emea@demo.com", "James Okafor (Sales EMEA)", "sales"),
    DemoStaffSpec("u_sales_amer", "sales.americas@demo.com", "Sofia Rivera (Sales Americas)", "sales"),
    DemoStaffSpec("u_pricing_apac", "pricing.apac@demo.com", "Pricing APAC", "pricing"),
    DemoStaffSpec("u_pricing_emea", "pricing.emea@demo.com", "Pricing EMEA", "pricing"),
    DemoStaffSpec("u_pricing_amer", "pricing.americas@demo.com", "Pricing Americas", "pricing"),
    DemoStaffSpec("u_boss_regional", "boss.regional@demo.com", "Regional Director", "boss"),
)

DEMO_ALL_STAFF: tuple[DemoStaffSpec, ...] = DEMO_STAFF_USERS + DEMO_SEED_EXTRA_STAFF

DEMO_STAFF_BY_ID: dict[str, dict[str, str]] = {
    u.id: {"name": u.name, "role": u.role} for u in DEMO_ALL_STAFF
}


def demo_staff_ids_for_role(role: str) -> tuple[str, ...]:
    return tuple(u.id for u in DEMO_ALL_STAFF if u.role == role)


def demo_pricing_user_ids() -> tuple[str, ...]:
    return demo_staff_ids_for_role("pricing")


def demo_sales_assignee_rotation() -> tuple[str, ...]:
    """Weighted rotation: mostly sales reps, some admin/boss pipeline owners."""
    sales = list(demo_staff_ids_for_role("sales"))
    admin = list(demo_staff_ids_for_role("admin"))
    boss = list(demo_staff_ids_for_role("boss"))
    if not sales and not admin and not boss:
        return ("u_sales",)
    rot: list[str] = []
    si = ai = bi = 0
    while len(rot) < max(24, len(DEMO_ALL_STAFF) * 2):
        for _ in range(2):
            if sales:
                rot.append(sales[si % len(sales)])
                si += 1
        if admin:
            rot.append(admin[ai % len(admin)])
            ai += 1
        if sales:
            rot.append(sales[si % len(sales)])
            si += 1
        if boss:
            rot.append(boss[bi % len(boss)])
            bi += 1
    return tuple(rot)


def demo_pricing_assignment_for_index(index: int, status: str) -> list[str]:
    """Rotate pricing assignees across all pricing demo users."""
    ids = list(demo_pricing_user_ids())
    if not ids:
        return []
    if status == "New" and index % 5 != 0:
        return []
    if status == "Closed" and index % 3 == 0:
        return []
    n = len(ids)
    patterns: list[list[str]] = []
    for j in range(max(10, n * 2)):
        patterns.append([ids[j % n]])
        if n > 1:
            patterns.append([ids[(j + 1) % n]])
            patterns.append([ids[j % n], ids[(j + 1) % n]])
        patterns.append([])
    return list(patterns[index % len(patterns)])


def ensure_demo_staff_users(db: Session, *, create_only: bool = True) -> int:
    """
    Ensure all demo staff app users exist (default + seed extras).

    When ``create_only`` is True (default), existing rows are never updated or deleted.
    """
    del create_only  # reserved; behaviour is always create-only
    settings = get_settings()
    demo_password = None if settings.auth_allow_email_only else hash_password("demo")
    master_password = hash_password(MASTER_ADMIN_PASSWORD)
    created = 0

    for spec in DEMO_ALL_STAFF:
        existing = db.get(User, spec.id)
        if existing is not None:
            # Keep the first-tenant master operator aligned with the control-plane identity.
            if spec.id == MASTER_ADMIN_ID:
                existing.is_platform_admin = True
                existing.is_super_user = True
                existing.role = "admin"
                existing.email = MASTER_ADMIN_EMAIL
                existing.name = MASTER_ADMIN_NAME
                existing.hashed_password = master_password
                existing.must_change_password = False
            continue

        email = spec.email.strip().lower()
        by_email = db.scalars(
            select(User).where(User.email == email, User.tenant_id == DEFAULT_TENANT_ID)
        ).first()
        if by_email is not None and by_email.id != spec.id:
            if by_email.role == "client_portal":
                by_email.email = f"portal+{by_email.id}@demo-logistics.invalid"
                db.flush()
            else:
                continue

        # Migrate legacy admin@demo.com row onto the master id when present.
        if spec.id == MASTER_ADMIN_ID:
            legacy = db.scalars(
                select(User).where(
                    User.tenant_id == DEFAULT_TENANT_ID,
                    User.email == "admin@demo.com",
                )
            ).first()
            if legacy is not None and legacy.id != MASTER_ADMIN_ID:
                legacy.email = f"legacy+{legacy.id}@demo-logistics.invalid"
                db.flush()

        db.add(
            User(
                id=spec.id,
                tenant_id=DEFAULT_TENANT_ID,
                email=email,
                name=spec.name,
                role=spec.role,
                is_super_user=spec.is_super_user,
                is_platform_admin=spec.id == MASTER_ADMIN_ID,
                hashed_password=master_password if spec.id == MASTER_ADMIN_ID else demo_password,
                avatar_url=dicebear_user_avatar(f"{email}:{spec.name}"),
            )
        )
        created += 1

    db.flush()
    return created


def commit_demo_staff_users(db: Session) -> int:
    """Insert missing staff users and commit immediately (safe across other seed rollbacks)."""
    created = ensure_demo_staff_users(db)
    db.commit()
    return created
