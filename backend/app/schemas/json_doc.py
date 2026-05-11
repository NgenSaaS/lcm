from typing import Any

from pydantic import BaseModel


class BrevoProxyRequest(BaseModel):
    payload: dict[str, Any]


class QuoteRespondRequest(BaseModel):
    token: str
    action: str  # accept | reject
