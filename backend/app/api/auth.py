from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.deps import CurrentUser
from app.models import User
from app.schemas.auth import ChangePasswordRequest, LoginRequest, TokenResponse, UserOut
from app.security import create_access_token, hash_password, verify_password
from app.services.user_auth_cache import invalidate_user_auth_cache, set_user_auth_cache
from app.services.password_policy import portal_password_change_required, validate_new_portal_password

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


@router.post("/login", response_model=TokenResponse)
def login(body: LoginRequest, db: Session = Depends(get_db)):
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

    must_change = portal_password_change_required(user) if is_portal else False
    token = create_access_token(user.id, {"email": user.email, "role": user.role})
    return TokenResponse(access_token=token, must_change_password=must_change)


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
