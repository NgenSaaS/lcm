"""Authentication — login, refresh, logout, OAuth SSO."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.deps import CurrentUser, security
from app.models import User
from app.rate_limit import enforce_rate_limit
from app.schemas.auth import (
    ChangePasswordRequest,
    LoginRequest,
    LogoutRequest,
    OAuthExchangeRequest,
    RefreshRequest,
    TokenResponse,
    UserOut,
)
from app.security import decode_token, hash_password, revoke_access_token, revoke_refresh_token, verify_password
from app.services.audit_log import audit_auth_event
from app.services.auth_tokens import issue_token_pair
from app.services.oauth_service import (
    build_oauth_start_url,
    handle_oauth_callback,
    list_oauth_providers,
    resolve_oauth_user,
)
from app.services.password_policy import portal_password_change_required, validate_new_portal_password
from app.services.token_revocation import get_refresh_user_id, pop_oauth_exchange
from app.services.user_auth_cache import set_user_auth_cache

router = APIRouter()


def _user_out(user: User) -> UserOut:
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
    )


def _authenticate_password_user(body: LoginRequest, db: Session) -> User:
    settings = get_settings()
    user = db.execute(select(User).where(User.email == str(body.email).lower().strip())).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")

    is_portal = user.role == "client_portal"
    if is_portal:
        if not user.hashed_password:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Password required")
        if not body.password or not verify_password(body.password, user.hashed_password):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    elif user.hashed_password:
        if not body.password or not verify_password(body.password, user.hashed_password):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    elif not settings.auth_allow_email_only:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Password required")
    return user


@router.post("/login", response_model=TokenResponse)
def login(body: LoginRequest, request: Request, db: Session = Depends(get_db)):
    settings = get_settings()
    enforce_rate_limit(
        request,
        scope="auth_login",
        limit=settings.rate_limit_login_per_minute,
        window_seconds=60,
        subject=str(body.email).lower().strip() or None,
    )
    user = _authenticate_password_user(body, db)
    audit_auth_event(db, action="login", email=user.email, user=user, request=request, summary="password_login")
    db.commit()
    return issue_token_pair(user)


@router.post("/refresh", response_model=TokenResponse)
def refresh_tokens(body: RefreshRequest, request: Request, db: Session = Depends(get_db)):
    payload = decode_token(body.refresh_token)
    if not payload or payload.get("typ") != "refresh":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")
    jti = str(payload.get("jti") or "")
    user_id = get_refresh_user_id(jti)
    if not user_id or user_id != str(payload.get("sub")):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh session expired")

    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")

    revoke_refresh_token(payload)
    audit_auth_event(db, action="token_refresh", email=user.email, user=user, request=request)
    db.commit()
    return issue_token_pair(user)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    request: Request,
    body: LogoutRequest | None = None,
    db: Session = Depends(get_db),
    creds=Depends(security),
):
    user: User | None = None
    if creds and creds.scheme.lower() == "bearer":
        payload = decode_token(creds.credentials)
        if payload and payload.get("typ") in (None, "access"):
            revoke_access_token(payload)
            user = db.get(User, str(payload.get("sub"))) if payload.get("sub") else None
    if body and body.refresh_token:
        refresh_payload = decode_token(body.refresh_token)
        if refresh_payload and refresh_payload.get("typ") == "refresh":
            revoke_refresh_token(refresh_payload)
            if not user and refresh_payload.get("sub"):
                user = db.get(User, str(refresh_payload["sub"]))

    if user:
        audit_auth_event(db, action="logout", email=user.email, user=user, request=request)
        db.commit()
    return None


@router.get("/oauth/providers")
def oauth_providers():
    return {"providers": list_oauth_providers()}


@router.get("/oauth/{provider}/start")
def oauth_start(provider: str, return_to: str | None = None):
    url = build_oauth_start_url(provider, return_to)
    return RedirectResponse(url=url, status_code=302)


@router.get("/oauth/{provider}/callback")
async def oauth_callback(provider: str, code: str, state: str):
    redirect_url = await handle_oauth_callback(provider, code, state)
    return RedirectResponse(url=redirect_url, status_code=302)


@router.post("/oauth/exchange", response_model=TokenResponse)
def oauth_exchange(body: OAuthExchangeRequest, request: Request, db: Session = Depends(get_db)):
    data = pop_oauth_exchange(body.exchange_code)
    if not data:
        raise HTTPException(status_code=400, detail="Invalid or expired OAuth exchange code")
    email = str(data.get("email") or "").lower()
    user = resolve_oauth_user(db, email)
    audit_auth_event(
        db,
        action="login",
        email=user.email,
        user=user,
        request=request,
        summary=f"oauth_{data.get('provider')}",
    )
    db.commit()
    return issue_token_pair(user)


@router.get("/me", response_model=UserOut)
def me(user: CurrentUser):
    return _user_out(user)


@router.post("/change-password", response_model=UserOut)
def change_password(body: ChangePasswordRequest, user: CurrentUser, db: Session = Depends(get_db)):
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
    db.commit()
    db.refresh(row)
    set_user_auth_cache(row)
    return _user_out(row)
