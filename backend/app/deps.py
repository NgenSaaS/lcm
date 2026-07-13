from typing import Annotated

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.security import decode_token
from app.services.user_access import (
    user_can_access_settings,
    user_can_bulk_import,
    user_can_edit_settings,
)
from app.services.user_auth_cache import load_authenticated_user

security = HTTPBearer(auto_error=False)


def get_current_user(
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(security)],
    db: Annotated[Session, Depends(get_db)],
) -> User:
    if not creds or creds.scheme.lower() != "bearer":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")
    payload = decode_token(creds.credentials)
    if not payload or not payload.get("sub"):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
    if payload.get("typ") not in (None, "access"):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token type")
    user = load_authenticated_user(db, str(payload["sub"]))
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    return user


DbSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]


def require_client_portal(user: CurrentUser) -> User:
    if user.role != "client_portal":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Client portal role required",
        )
    if not user.client_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Portal account is not linked to a client record",
        )
    return user


PortalUser = Annotated[User, Depends(require_client_portal)]

_STAFF_ROLES = frozenset({"admin", "sales", "pricing", "boss"})


def require_staff(user: CurrentUser) -> User:
    """Blocks ``client_portal`` from CRM bootstrap routes (clients, invoices, …)."""
    if user.role not in _STAFF_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Staff access required",
        )
    return user


StaffUser = Annotated[User, Depends(require_staff)]


def require_sales_pipeline(user: CurrentUser) -> User:
    if user.role not in ("admin", "sales", "boss"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Sales pipeline access required",
        )
    return user


SalesPipelineUser = Annotated[User, Depends(require_sales_pipeline)]


def require_admin(user: CurrentUser) -> User:
    """Admin-only API surfaces; management (boss) has the same access for parity with the app UI."""
    if user.role not in ("admin", "boss"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin or management (boss) role required",
        )
    return user


AdminUser = Annotated[User, Depends(require_admin)]


def require_settings_access(user: CurrentUser) -> User:
    if not user_can_access_settings(user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Settings access requires management (boss) or super admin",
        )
    return user


def require_settings_edit(user: CurrentUser) -> User:
    if not user_can_edit_settings(user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Settings changes require super admin",
        )
    return user


SettingsUser = Annotated[User, Depends(require_settings_access)]
SettingsEditUser = Annotated[User, Depends(require_settings_edit)]


def require_bulk_import(user: CurrentUser) -> User:
    if not user_can_bulk_import(user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bulk import requires super admin",
        )
    return user


BulkImportUser = Annotated[User, Depends(require_bulk_import)]
