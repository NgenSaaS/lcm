from datetime import datetime, timezone
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import User
from app.security import decode_token, extract_bearer_token
from app.services.auth_cookies import ACCESS_COOKIE
from app.services.password_policy import portal_password_change_required
from app.services.token_denylist import is_jti_denied
from app.services.user_access import (
    user_can_access_settings,
    user_can_bulk_import,
    user_can_edit_settings,
)
from app.services.user_auth_cache import load_authenticated_user
from app.tenant_context import TenantInfo, get_current_tenant_id, is_platform_mode

security = HTTPBearer(auto_error=False)


def _token_from_request(
    request: Request,
    creds: HTTPAuthorizationCredentials | None,
) -> tuple[str | None, bool]:
    """Return (token, used_bearer). Bearer takes precedence over cookie."""
    if creds and creds.scheme.lower() == "bearer" and creds.credentials:
        return creds.credentials, True
    bearer = extract_bearer_token(request)
    if bearer:
        return bearer, True
    if get_settings().auth_cookie_enabled:
        cookie = request.cookies.get(ACCESS_COOKIE)
        if cookie:
            return cookie, False
    return None, False


def _payload_still_valid(payload: dict, user: User) -> bool:
    if is_jti_denied(payload.get("jti")):
        return False
    typ = payload.get("typ")
    if typ and typ != "access":
        return False
    # Invalidate access tokens issued before password change.
    # Compare at whole-second resolution: JWT ``iat`` is typically an int, while
    # ``password_changed_at`` has microsecond precision — a same-second token
    # must remain valid.
    changed = user.password_changed_at
    if changed is not None:
        if changed.tzinfo is None:
            changed = changed.replace(tzinfo=timezone.utc)
        iat = payload.get("iat")
        if iat is not None:
            try:
                iat_ts = float(iat) if not isinstance(iat, datetime) else iat.timestamp()
            except (TypeError, ValueError):
                iat_ts = None
            if iat_ts is not None and int(changed.timestamp()) > int(iat_ts):
                return False
    return True


def get_current_tenant(request: Request) -> TenantInfo | None:
    return getattr(request.state, "tenant", None)


def require_tenant(request: Request) -> TenantInfo:
    tenant = get_current_tenant(request)
    if not tenant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Workspace not found",
        )
    return tenant


def get_current_user(
    request: Request,
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(security)],
    db: Annotated[Session, Depends(get_db)],
) -> User:
    token, _ = _token_from_request(request, creds)
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")
    payload = decode_token(token)
    if not payload or not payload.get("sub"):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
    user = load_authenticated_user(db, str(payload["sub"]))
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    if not _payload_still_valid(payload, user):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token revoked")

    # Platform admins only on platform routes
    if getattr(user, "is_platform_admin", False) and not user.tenant_id:
        if not is_platform_mode() and not request.url.path.startswith("/api/platform"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Platform admin cannot access tenant workspace APIs",
            )
        return user

    tenant = get_current_tenant(request)
    token_tenant = payload.get("tenant_id")
    if tenant:
        if user.tenant_id and user.tenant_id != tenant.id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token tenant mismatch",
            )
        if token_tenant and str(token_tenant) != tenant.id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token tenant mismatch",
            )
    elif token_tenant and get_current_tenant_id() and str(token_tenant) != get_current_tenant_id():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token tenant mismatch",
        )
    return user


DbSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]
CurrentTenant = Annotated[TenantInfo, Depends(require_tenant)]
OptionalTenant = Annotated[TenantInfo | None, Depends(get_current_tenant)]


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
    # Server-side gate: temporary passwords cannot call portal business APIs
    if portal_password_change_required(user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Password change required",
        )
    return user


PortalUser = Annotated[User, Depends(require_client_portal)]

_STAFF_ROLES = frozenset({"admin", "sales", "pricing", "boss"})


def require_staff(user: CurrentUser) -> User:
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
    if user.role not in ("admin", "boss"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin or management (boss) role required",
        )
    return user


AdminUser = Annotated[User, Depends(require_admin)]


def require_platform_admin(user: CurrentUser) -> User:
    if not getattr(user, "is_platform_admin", False):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Platform admin required",
        )
    return user


PlatformAdmin = Annotated[User, Depends(require_platform_admin)]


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


def require_module(module_code: str):
    """FastAPI dependency factory — 403 when the tenant module is disabled."""

    def _dep(db: Annotated[Session, Depends(get_db)]) -> None:
        from app.services.tenant_modules import assert_module

        assert_module(db, module_code)

    return _dep


def ModuleEnabled(module_code: str):
    """Annotated dependency alias: ``_mod: Annotated[None, Depends(ModuleEnabled(\"clients\"))]``."""
    return Depends(require_module(module_code))
