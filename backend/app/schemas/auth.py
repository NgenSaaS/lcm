from pydantic import BaseModel, ConfigDict, EmailStr, Field, model_validator
from pydantic.alias_generators import to_camel

from app.schemas.common import OptStr


class LoginRequest(BaseModel):
    email: EmailStr
    password: str | None = Field(default=None, max_length=512)
    mfa_code: str | None = Field(default=None, max_length=16, alias="mfaCode")
    mfa_token: str | None = Field(default=None, max_length=2048, alias="mfaToken")
    #: Mobile / explicit workspace bind (preferred over Host for native clients).
    tenant_slug: str | None = Field(default=None, max_length=63, alias="tenantSlug")

    model_config = ConfigDict(populate_by_name=True)


class TokenResponse(BaseModel):
    access_token: str = ""
    token_type: str = "bearer"
    #: Present for native / Bearer clients (cookies remain primary for browsers).
    refresh_token: str | None = Field(default=None, serialization_alias="refreshToken")
    must_change_password: bool = Field(default=False, serialization_alias="mustChangePassword")
    mfa_required: bool = Field(default=False, serialization_alias="mfaRequired")
    mfa_token: str | None = Field(default=None, serialization_alias="mfaToken")

    model_config = ConfigDict(populate_by_name=True)


class UserOut(BaseModel):
    id: str
    email: str
    name: str
    role: str
    avatar_url: str | None = None
    client_id: str | None = None
    must_change_password: bool = False
    is_super_user: bool = False
    #: SaaS tenant this user belongs to (NULL for platform operators).
    tenant_id: str | None = None
    tenant_slug: str | None = None
    is_platform_admin: bool = False
    #: Toggleable + always-on module codes enabled for the current workspace.
    enabled_modules: list[str] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True, populate_by_name=True, alias_generator=to_camel)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=512)
    new_password: str = Field(..., min_length=12, max_length=512)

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
