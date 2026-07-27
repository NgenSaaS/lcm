import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.list_params import list_pagination_params, run_list_page
from app.config import get_settings
from app.crud.user_list import invalidate_user_list_caches, list_users_page
from app.database import get_db
from app.deps import AdminUser, StaffUser
from app.services.super_admin import user_can_reset_any_password
from app.services.user_access import user_can_assign_super_user
from app.models import User
from app.schemas.auth import UserCreate, UserOut, UserUpdate
from app.security import hash_password
from app.services.password_policy import portal_password_change_required, validate_staff_password
from app.services.app_shell_cache import invalidate_app_shell_cache
from app.services.user_auth_cache import invalidate_user_auth_cache, set_user_auth_cache
from app.services.audit import record_audit
from app.services.entitlements import assert_seat_available, assert_subscription_active
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

router = APIRouter()


def _tid() -> str:
    return get_current_tenant_id() or DEFAULT_TENANT_ID


def _owned_user(db: Session, user_id: str) -> User | None:
    row = db.get(User, user_id)
    if not row or row.tenant_id != _tid():
        return None
    return row


def _user_out(row: User) -> UserOut:
    must = portal_password_change_required(row) if row.role == "client_portal" else False
    return UserOut(
        id=row.id,
        email=row.email,
        name=row.name,
        role=row.role,
        avatar_url=row.avatar_url,
        client_id=row.client_id,
        must_change_password=must,
        is_super_user=bool(row.is_super_user) if row.role == "admin" else False,
    )


def _user_out_dict(row: User) -> dict:
    return _user_out(row).model_dump(by_alias=True)


@router.get("/{user_id}", response_model=UserOut)
def get_user(user_id: str, _admin: AdminUser, db: Session = Depends(get_db)):
    row = _owned_user(db, user_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    return _user_out(row)


@router.get("")
def list_users(
    _user: StaffUser,
    db: Session = Depends(get_db),
    category: Literal["app", "client", "all"] = Query("all"),
    pagination: tuple[int, int, str | None] = Depends(list_pagination_params),
):
    limit, offset, cursor = pagination
    return run_list_page(
        lambda: list_users_page(
            db,
            category=category,
            limit=limit,
            offset=offset,
            cursor=cursor,
            row_to_api=_user_out_dict,
        )
    )


@router.post("", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_user(_admin: AdminUser, body: UserCreate, db: Session = Depends(get_db)):
    if str(body.role).strip() == "client_portal":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Client portal accounts are created automatically when a client is added",
        )
    assert_subscription_active(db)
    assert_seat_available(db)
    tid = _tid()
    email = str(body.email).lower().strip()
    if db.scalars(select(User).where(User.email == email, User.tenant_id == tid)).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already exists")
    uid = (body.id or "").strip() or f"u_{uuid.uuid4().hex[:12]}"
    if db.get(User, uid):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="User id already exists")
    settings = get_settings()
    hashed = None
    if body.password:
        err = validate_staff_password(body.password)
        if err:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err)
        hashed = hash_password(body.password)
    if not hashed and not settings.auth_allow_email_only:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password is required")
    avatar = (body.avatar_url or "").strip() or None
    role = body.role.strip()
    is_super = bool(body.is_super_user) if role == "admin" else False
    if is_super and not user_can_assign_super_user(_admin):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only management or a super admin can grant super user access",
        )
    row = User(
        id=uid,
        tenant_id=tid,
        email=email,
        name=body.name.strip(),
        role=role,
        hashed_password=hashed,
        avatar_url=avatar,
        client_id=None,
        is_super_user=is_super,
    )
    db.add(row)
    record_audit(
        db,
        action="user.create",
        actor_user_id=_admin.id,
        tenant_id=tid,
        resource_type="user",
        resource_id=uid,
        metadata={"email": email, "role": role},
    )
    db.commit()
    db.refresh(row)
    set_user_auth_cache(row)
    invalidate_user_list_caches()
    invalidate_app_shell_cache()
    return _user_out(row)


@router.put("/{user_id}", response_model=UserOut)
def update_user(user_id: str, _admin: AdminUser, body: UserUpdate, db: Session = Depends(get_db)):
    row = _owned_user(db, user_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)

    patch = body.model_dump(exclude_unset=True)

    actor_may_reset_pw = user_can_reset_any_password(_admin)

    if row.role == "client_portal":
        allowed = {"name", "avatar_url"}
        if actor_may_reset_pw:
            allowed = allowed | {"password"}
        disallowed = set(patch.keys()) - allowed
        if disallowed:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Client portal users are managed via Clients (email/login syncs from client record)",
            )

    if row.role != "client_portal" and "role" in patch and str(patch["role"]).strip() == "client_portal":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Client portal accounts are created automatically when a client is added",
        )

    if "email" in patch:
        email = str(patch["email"]).lower().strip()
        other = db.scalars(
            select(User).where(
                User.email == email, User.tenant_id == _tid(), User.id != user_id
            )
        ).first()
        if other:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already exists")
        row.email = email
    if "name" in patch:
        row.name = str(patch["name"]).strip()
    if "role" in patch:
        row.role = str(patch["role"]).strip()
        if row.role != "admin":
            row.is_super_user = False
    if "is_super_user" in patch and patch["is_super_user"] is not None:
        if not user_can_assign_super_user(_admin):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only management or a super admin can change super user access",
            )
        if row.role != "admin":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Super user flag applies only to admin role",
            )
        row.is_super_user = bool(patch["is_super_user"])
    if "password" in patch:
        if not actor_may_reset_pw:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only a super admin can reset passwords",
            )
        pw = patch["password"]
        if not pw or not str(pw).strip():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Password is required",
            )
        err = validate_staff_password(str(pw).strip())
        if err:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err)
        row.hashed_password = hash_password(str(pw).strip())
        if row.role == "client_portal":
            row.must_change_password = True
            row.password_changed_at = None
        else:
            # Invalidate existing JWTs for this user
            from datetime import datetime, timezone

            row.password_changed_at = datetime.now(timezone.utc)
    if "avatar_url" in patch:
        au = patch["avatar_url"]
        row.avatar_url = (str(au).strip() or None) if au is not None else None
    if "client_id" in patch and row.role != "client_portal":
        cid = patch["client_id"]
        row.client_id = str(cid).strip() or None if cid is not None else None
    db.commit()
    db.refresh(row)
    set_user_auth_cache(row)
    invalidate_user_list_caches()
    invalidate_app_shell_cache()
    record_audit(
        db,
        action="user.update",
        actor_user_id=_admin.id,
        resource_type="user",
        resource_id=user_id,
        metadata={"fields": sorted(patch.keys())},
        commit=True,
    )
    return _user_out(row)


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(user_id: str, _admin: AdminUser, db: Session = Depends(get_db)):
    if user_id == _admin.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot delete your own account")
    row = _owned_user(db, user_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    if row.role == "client_portal":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Delete the CRM client record to remove the linked portal login",
        )
    db.delete(row)
    db.commit()
    invalidate_user_auth_cache(user_id)
    invalidate_user_list_caches()
    invalidate_app_shell_cache()
    record_audit(
        db,
        action="user.delete",
        actor_user_id=_admin.id,
        resource_type="user",
        resource_id=user_id,
        commit=True,
    )
    return None
