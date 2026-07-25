from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.deps import CurrentUser
from app.models import User
from app.schemas.auth import ChangePasswordRequest, LoginRequest, TokenResponse, UserOut
from app.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    limiter,
    login_rate_limit_string,
    verify_password,
)
from app.services.auth_cookies import (
    ACCESS_COOKIE,
    REFRESH_COOKIE,
    clear_auth_cookies,
    new_csrf_token,
    set_auth_cookies,
)
from app.services.password_policy import portal_password_change_required, validate_new_portal_password
from app.services.token_denylist import deny_jti
from app.services.user_auth_cache import set_user_auth_cache
from app.services.audit import audit_from_request
from app.tenant_context import (
    DEFAULT_TENANT_ID,
    get_current_tenant_id,
    get_current_tenant_slug,
    is_platform_mode,
)

router = APIRouter()


def _tid() -> str:
    return get_current_tenant_id() or DEFAULT_TENANT_ID


def _tenant_slug_for(request: Request, user: User) -> str | None:
    """Best-effort tenant slug for a user — from request state, then context."""
    if not user.tenant_id:
        return None
    tenant = getattr(request.state, "tenant", None)
    if tenant is not None and getattr(tenant, "id", None) == user.tenant_id:
        return tenant.slug
    if get_current_tenant_id() == user.tenant_id:
        return get_current_tenant_slug()
    return None


def _user_out(user: User, tenant_slug: str | None = None) -> UserOut:
    must = portal_password_change_required(user) if user.role == "client_portal" else False
    return UserOut(
        id=user.id,
        email=user.email,
        name=user.name,
        role=user.role,
        avatar_url=user.avatar_url,
        client_id=user.client_id,
        must_change_password=must,
        is_super_user=bool(user.is_super_user) if user.role == "admin" else False,
        tenant_id=user.tenant_id,
        tenant_slug=tenant_slug,
        is_platform_admin=bool(getattr(user, "is_platform_admin", False)),
    )


def _issue_tokens(user: User, response: Response, tenant_slug: str | None = None) -> TokenResponse:
    settings = get_settings()
    claims: dict = {"email": user.email, "role": user.role}
    if user.tenant_id:
        claims["tenant_id"] = user.tenant_id
        slug = tenant_slug or get_current_tenant_slug()
        if slug:
            claims["tenant_slug"] = slug
    elif getattr(user, "is_platform_admin", False):
        claims["is_platform_admin"] = True
    token = create_access_token(user.id, claims)
    refresh = create_refresh_token(user.id)
    csrf = new_csrf_token()
    if settings.auth_cookie_enabled:
        set_auth_cookies(response, access_token=token, csrf_token=csrf, refresh_token=refresh)
    must_change = portal_password_change_required(user) if user.role == "client_portal" else False
    return TokenResponse(access_token=token, must_change_password=must_change)


@router.post("/login", response_model=TokenResponse)
@limiter.limit(login_rate_limit_string)
def login(
    request: Request,
    response: Response,
    body: LoginRequest,
    db: Session = Depends(get_db),
):
    settings = get_settings()
    email = str(body.email).lower().strip()
    if is_platform_mode():
        # Platform control-plane login: operators have tenant_id NULL + is_platform_admin.
        user = db.execute(
            select(User).where(
                User.email == email,
                User.tenant_id.is_(None),
                User.is_platform_admin.is_(True),
            )
        ).scalar_one_or_none()
    else:
        user = db.execute(
            select(User).where(
                User.email == email,
                User.tenant_id == _tid(),
            )
        ).scalar_one_or_none()
    if not user:
        audit_from_request(
            db,
            request,
            action="auth.login_failed",
            metadata={"email": email},
            commit=True,
        )
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")

    is_portal = user.role == "client_portal"

    if is_portal:
        if not user.hashed_password:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Password required")
        if not body.password or not verify_password(body.password, user.hashed_password):
            audit_from_request(
                db,
                request,
                action="auth.login_failed",
                actor_user_id=user.id,
                tenant_id=user.tenant_id,
                commit=True,
            )
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    elif user.hashed_password:
        if not body.password or not verify_password(body.password, user.hashed_password):
            audit_from_request(
                db,
                request,
                action="auth.login_failed",
                actor_user_id=user.id,
                tenant_id=user.tenant_id,
                commit=True,
            )
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    elif not settings.auth_allow_email_only:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Password required")

    audit_from_request(
        db,
        request,
        action="auth.login_success",
        actor_user_id=user.id,
        tenant_id=user.tenant_id,
        commit=True,
    )
    return _issue_tokens(user, response, tenant_slug=_tenant_slug_for(request, user))


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    """Clear auth cookies and denylist current access/refresh JTIs."""
    actor = None
    for name in (ACCESS_COOKIE, REFRESH_COOKIE):
        raw = request.cookies.get(name)
        if not raw:
            continue
        payload = decode_token(raw)
        if payload and payload.get("jti"):
            deny_jti(str(payload["jti"]), payload.get("exp"))
        if payload and payload.get("sub"):
            actor = str(payload["sub"])
    audit_from_request(db, request, action="auth.logout", actor_user_id=actor, commit=True)
    clear_auth_cookies(response)
    return None


@router.post("/refresh", response_model=TokenResponse)
@limiter.limit(login_rate_limit_string)
def refresh_session(request: Request, response: Response, db: Session = Depends(get_db)):
    """Rotate access token using httpOnly refresh cookie (or Bearer refresh typ)."""
    raw = request.cookies.get(REFRESH_COOKIE)
    if not raw:
        auth = request.headers.get("Authorization") or ""
        parts = auth.split()
        if len(parts) == 2 and parts[0].lower() == "bearer":
            raw = parts[1]
    if not raw:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token required")
    payload = decode_token(raw)
    if not payload or payload.get("typ") != "refresh" or not payload.get("sub"):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")
    from app.services.token_denylist import is_jti_denied

    if is_jti_denied(payload.get("jti")):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token revoked")
    user = db.get(User, str(payload["sub"]))
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    # Rotate: denylist old refresh
    deny_jti(str(payload.get("jti")), payload.get("exp"))
    return _issue_tokens(user, response, tenant_slug=_tenant_slug_for(request, user))


@router.get("/me", response_model=UserOut)
def me(request: Request, user: CurrentUser):
    return _user_out(user, tenant_slug=_tenant_slug_for(request, user))


@router.post("/change-password", response_model=UserOut)
def change_password(
    request: Request,
    body: ChangePasswordRequest,
    user: CurrentUser,
    response: Response,
    db: Session = Depends(get_db),
):
    if user.role != "client_portal":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not available for this account type")

    row = db.get(User, user.id)
    if not row or not row.hashed_password:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Account cannot change password")

    if not verify_password(body.current_password, row.hashed_password):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect")

    err = validate_new_portal_password(row.email, body.new_password)
    if err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err)

    row.hashed_password = hash_password(body.new_password)
    row.must_change_password = False
    row.password_changed_at = datetime.now(timezone.utc)
    audit_from_request(
        db,
        request,
        action="auth.password_change",
        actor_user_id=row.id,
        tenant_id=row.tenant_id,
        resource_type="user",
        resource_id=row.id,
    )
    db.commit()
    db.refresh(row)
    set_user_auth_cache(row)
    slug = _tenant_slug_for(request, row)
    # Re-issue cookies so old access JWT (iat before password change) is replaced
    _issue_tokens(row, response, tenant_slug=slug)
    return _user_out(row, tenant_slug=slug)
