from pydantic import BaseModel, ConfigDict, EmailStr, Field, model_validator
from pydantic.alias_generators import to_camel

from app.schemas.common import OptStr


class LoginRequest(BaseModel):
    email: EmailStr
    password: str | None = Field(default=None, max_length=512)


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str | None = None
    token_type: str = "bearer"
    must_change_password: bool = Field(default=False, serialization_alias="mustChangePassword")

    model_config = ConfigDict(populate_by_name=True)


class RefreshRequest(BaseModel):
    refresh_token: str = Field(..., min_length=10)

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class LogoutRequest(BaseModel):
    refresh_token: str | None = Field(default=None, max_length=4096)

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class OAuthExchangeRequest(BaseModel):
    exchange_code: str = Field(..., min_length=8)

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class UserOut(BaseModel):
    id: str
    email: str
    name: str
    role: str
    avatar_url: str | None = None
    client_id: str | None = None
    must_change_password: bool = False
    is_super_user: bool = False

    model_config = ConfigDict(from_attributes=True, populate_by_name=True, alias_generator=to_camel)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=512)
    new_password: str = Field(..., min_length=8, max_length=512)

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)


class UserCreate(BaseModel):
    email: EmailStr
    name: str = Field(..., min_length=1)
    role: str
    password: str | None = Field(default=None, max_length=512)
    id: str | None = None
    avatar_url: str | None = None
    client_id: OptStr = None
    is_super_user: bool = False

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)

    @model_validator(mode="after")
    def _portal_needs_client(self) -> "UserCreate":
        if str(self.role).strip() == "client_portal" and not str(self.client_id or "").strip():
            raise ValueError("clientId is required for client_portal users")
        if self.is_super_user and str(self.role).strip() != "admin":
            raise ValueError("isSuperUser applies only to admin role")
        return self


class UserUpdate(BaseModel):
    email: EmailStr | None = None
    name: str | None = None
    role: str | None = None
    password: str | None = Field(default=None, max_length=512)
    avatar_url: str | None = None
    client_id: OptStr = None
    is_super_user: bool | None = None

    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)
