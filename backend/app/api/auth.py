from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.deps import CurrentUser
from app.api.list_params import list_pagination_params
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
    set_tenant_context,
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


def _user_out(
    user: User,
    tenant_slug: str | None = None,
    *,
    enabled_modules: list[str] | None = None,
) -> UserOut:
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
        enabled_modules=list(enabled_modules or []),
    )


def _issue_tokens(
    user: User,
    response: Response,
    tenant_slug: str | None = None,
    *,
    request: Request | None = None,
    db: Session | None = None,
) -> TokenResponse:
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
    if db is not None:
        from app.services.sessions import jti_from_token, record_session

        jti = jti_from_token(token)
        if jti:
            record_session(
                db,
                jti=jti,
                user_id=user.id,
                tenant_id=user.tenant_id,
                request=request,
            )
            db.commit()
    must_change = portal_password_change_required(user) if user.role == "client_portal" else False
    # Always return refresh in JSON for mobile SecureStore; browsers still get httpOnly cookies.
    return TokenResponse(
        access_token=token,
        refresh_token=refresh,
        must_change_password=must_change,
    )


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

    # Mobile / explicit workspace: bind tenant before user lookup.
    if body.tenant_slug:
        from app.services.tenant_resolve import is_valid_tenant_slug, load_tenant_by_slug

        slug = str(body.tenant_slug).strip().lower()
        if not is_valid_tenant_slug(slug):
            raise HTTPException(status_code=400, detail="Invalid workspace slug")
        info = load_tenant_by_slug(db, slug)
        if not info:
            raise HTTPException(status_code=404, detail="Workspace not found")
        if info.status == "suspended":
            raise HTTPException(status_code=403, detail="Workspace is suspended")
        set_tenant_context(tenant_id=info.id, tenant_slug=info.slug, platform=False)
        request.state.tenant = info

    # Complete MFA challenge (password already verified when mfa_token was issued).
    if body.mfa_token:
        pending = decode_token(body.mfa_token)
        if not pending or pending.get("typ") != "mfa_pending" or not pending.get("sub"):
            raise HTTPException(status_code=400, detail="Invalid MFA token")
        user = db.get(User, str(pending["sub"]))
        if not user:
            raise HTTPException(status_code=401, detail="Invalid credentials")
        from app.services.mfa import verify_user_mfa

        if not body.mfa_code or not verify_user_mfa(db, user.id, body.mfa_code):
            raise HTTPException(status_code=401, detail="Invalid MFA code")
        audit_from_request(
            db,
            request,
            action="auth.login_success",
            actor_user_id=user.id,
            tenant_id=user.tenant_id,
            commit=True,
        )
        from app.services.analytics_events import track_event

        track_event(db, "auth.login", tenant_id=user.tenant_id, user_id=user.id, commit=True)
        return _issue_tokens(
            user, response, tenant_slug=_tenant_slug_for(request, user), request=request, db=db
        )

    if is_platform_mode():
        # Platform operators normally belong to the protected management tenant.
        # Tenant-less operators remain supported for backwards compatibility.
        user = db.execute(
            select(User).where(
                User.email == email,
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

    from app.services.mfa import mfa_is_enabled, verify_user_mfa
    import uuid
    import jwt
    from datetime import timedelta

    if mfa_is_enabled(db, user.id):
        if body.mfa_code:
            if not verify_user_mfa(db, user.id, body.mfa_code):
                raise HTTPException(status_code=401, detail="Invalid MFA code")
        else:
            pending_claims = {
                "sub": user.id,
                "typ": "mfa_pending",
                "email": user.email,
                "jti": str(uuid.uuid4()),
                "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
                "iat": datetime.now(timezone.utc),
            }
            pending = jwt.encode(
                pending_claims, settings.jwt_secret, algorithm=settings.jwt_algorithm
            )
            return TokenResponse(access_token="", mfa_required=True, mfa_token=pending)

    audit_from_request(
        db,
        request,
        action="auth.login_success",
        actor_user_id=user.id,
        tenant_id=user.tenant_id,
        commit=True,
    )
    from app.services.analytics_events import track_event

    track_event(db, "auth.login", tenant_id=user.tenant_id, user_id=user.id, commit=True)
    slug = None
    if body.tenant_slug:
        slug = str(body.tenant_slug).strip().lower()
    else:
        slug = _tenant_slug_for(request, user)
    return _issue_tokens(
        user, response, tenant_slug=slug, request=request, db=db
    )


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
def me(request: Request, user: CurrentUser, db: Session = Depends(get_db)):
    modules: list[str] = []
    tid = user.tenant_id or get_current_tenant_id()
    if tid:
        from app.services.tenant_modules import get_enabled_modules

        modules = sorted(get_enabled_modules(db, tid))
    return _user_out(user, tenant_slug=_tenant_slug_for(request, user), enabled_modules=modules)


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
    _issue_tokens(row, response, tenant_slug=slug, request=request, db=db)
    return _user_out(row, tenant_slug=slug)


# ---------------------------------------------------------------------------
# MFA / sessions / OIDC
# ---------------------------------------------------------------------------


@router.post("/mfa/enroll")
def mfa_enroll(user: CurrentUser, db: Session = Depends(get_db)):
    if user.role == "client_portal":
        raise HTTPException(status_code=403, detail="Not available for portal users")
    from app.services.mfa import generate_totp_secret, provisioning_uri, store_pending_secret

    secret = generate_totp_secret()
    store_pending_secret(db, user.id, user.tenant_id, secret)
    db.commit()
    return {
        "secret": secret,
        "otpauthUri": provisioning_uri(email=user.email, secret=secret),
    }


@router.post("/mfa/confirm")
def mfa_confirm(body: dict, user: CurrentUser, db: Session = Depends(get_db)):
    from app.services.mfa import enable_mfa
    from app.services.audit import record_audit

    code = str(body.get("code") or body.get("mfaCode") or "")
    if not enable_mfa(db, user.id, code):
        raise HTTPException(status_code=400, detail="Invalid MFA code")
    record_audit(db, action="auth.mfa_enable", actor_user_id=user.id, tenant_id=user.tenant_id)
    db.commit()
    return {"enabled": True}


@router.post("/mfa/disable")
def mfa_disable(body: dict, user: CurrentUser, db: Session = Depends(get_db)):
    from app.services.mfa import disable_mfa, verify_user_mfa
    from app.services.audit import record_audit

    code = str(body.get("code") or body.get("mfaCode") or "")
    if not verify_user_mfa(db, user.id, code):
        raise HTTPException(status_code=400, detail="Invalid MFA code")
    disable_mfa(db, user.id)
    record_audit(db, action="auth.mfa_disable", actor_user_id=user.id, tenant_id=user.tenant_id)
    db.commit()
    return {"enabled": False}


@router.get("/mfa/status")
def mfa_status(user: CurrentUser, db: Session = Depends(get_db)):
    from app.services.mfa import mfa_is_enabled

    return {"enabled": mfa_is_enabled(db, user.id)}


@router.get("/sessions")
def auth_sessions(
    user: CurrentUser,
    db: Session = Depends(get_db),
    pagination: tuple[int, int, str | None] = Depends(list_pagination_params),
):
    from app.services.sessions import count_sessions, list_sessions

    limit, offset, _cursor = pagination
    total = count_sessions(db, user.id)
    rows = list_sessions(db, user.id, limit=limit, offset=offset)
    items = [
        {
            "id": r.id,
            "ip": r.ip,
            "userAgent": r.user_agent,
            "createdAt": r.created_at,
        }
        for r in rows
    ]
    return {
        "items": items,
        "total": int(total),
        "limit": limit,
        "offset": offset,
        "hasMore": offset + len(items) < int(total),
        "nextCursor": None,
    }


@router.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_auth_session(session_id: str, user: CurrentUser, db: Session = Depends(get_db)):
    from app.services.sessions import revoke_session

    if not revoke_session(db, user.id, session_id):
        raise HTTPException(status_code=404, detail="Session not found")
    db.commit()
    return None


@router.get("/oidc/start")
def oidc_start(request: Request, db: Session = Depends(get_db)):
    if is_platform_mode():
        raise HTTPException(status_code=400, detail="OIDC not available on platform host")
    from app.services.entitlements import assert_feature
    from app.services.oidc import build_authorize_url, get_idp, new_oidc_state
    from app.redis_cache import cache_set

    assert_feature(db, "sso")
    tid = _tid()
    idp = get_idp(db, tid)
    if not idp or not idp.enabled:
        raise HTTPException(status_code=404, detail="SSO not configured")
    settings = get_settings()
    state = new_oidc_state()
    cache_set(f"crm:oidc:state:{state}", {"tenant_id": tid}, ttl=600)
    redirect_uri = f"{(settings.root_url or str(request.base_url)).rstrip('/')}/api/auth/oidc/callback"
    url = build_authorize_url(
        issuer=idp.issuer,
        client_id=idp.client_id,
        redirect_uri=redirect_uri,
        state=state,
        scopes=idp.scopes,
    )
    return {"url": url}


@router.get("/oidc/callback")
def oidc_callback(
    request: Request,
    response: Response,
    code: str = "",
    state: str = "",
    db: Session = Depends(get_db),
):
    from app.redis_cache import cache_get, cache_delete
    from app.services.oidc import (
        exchange_code,
        fetch_userinfo,
        get_idp,
        idp_client_secret,
    )
    from fastapi.responses import RedirectResponse

    if not code or not state:
        raise HTTPException(status_code=400, detail="Missing code/state")
    cached = cache_get(f"crm:oidc:state:{state}")
    if not isinstance(cached, dict) or not cached.get("tenant_id"):
        raise HTTPException(status_code=400, detail="Invalid state")
    tid = str(cached["tenant_id"])
    cache_delete(f"crm:oidc:state:{state}")
    idp = get_idp(db, tid)
    if not idp or not idp.enabled:
        raise HTTPException(status_code=404, detail="SSO not configured")
    settings = get_settings()
    redirect_uri = f"{(settings.root_url or str(request.base_url)).rstrip('/')}/api/auth/oidc/callback"
    tokens = exchange_code(
        issuer=idp.issuer,
        client_id=idp.client_id,
        client_secret=idp_client_secret(idp),
        code=code,
        redirect_uri=redirect_uri,
    )
    info = fetch_userinfo(idp.issuer, tokens.get("access_token") or "")
    email = str(info.get("email") or "").lower().strip()
    if not email:
        raise HTTPException(status_code=400, detail="OIDC email claim required")
    user = db.scalar(select(User).where(User.tenant_id == tid, User.email == email))
    if not user:
        raise HTTPException(status_code=403, detail="No matching user for SSO email")
    slug = _tenant_slug_for(request, user)
    _issue_tokens(user, response, tenant_slug=slug, request=request, db=db)
    # Prefer browser redirect to app root
    return RedirectResponse(url="/", status_code=302)
