"""Issue and rotate JWT access/refresh token pairs."""
from __future__ import annotations

from app.models import User
from app.schemas.auth import TokenResponse
from app.security import create_access_token, create_refresh_token
from app.services.password_policy import portal_password_change_required


def issue_token_pair(user: User) -> TokenResponse:
    extra = {"email": user.email, "role": user.role}
    access_token, _, _ = create_access_token(user.id, extra)
    refresh_token, _, _ = create_refresh_token(user.id, extra)
    must_change = portal_password_change_required(user) if user.role == "client_portal" else False
    return TokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        must_change_password=must_change,
    )
