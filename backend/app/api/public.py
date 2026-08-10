from datetime import datetime, timezone
import html
import secrets

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import HTMLResponse, RedirectResponse
from sqlalchemy.orm import Session

from app.config import get_settings
from app.crud.list_query import invalidate_list_cache, tenant_list_keys
from app.database import get_db
from app.crud import settings as settings_crud
from app.models import Quotation
from app.schemas.json_doc import QuoteRespondRequest
from app.security import limiter
from app.services.tenant_modules import assert_module
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id, is_platform_mode

router = APIRouter()


def _tid() -> str:
    return get_current_tenant_id() or DEFAULT_TENANT_ID


def _assert_quotations_module(db: Session) -> None:
    assert_module(db, "quotations", _tid())

@router.get("/branding")
def get_public_branding(db: Session = Depends(get_db)):
    # Apex / platform has no dedicated branding store — empty keeps marketing defaults.
    if is_platform_mode():
        return {}
    branding = settings_crud.get_crm_branding_settings(db, _tid()) or {}
    appearance = settings_crud.get_appearance_settings(db, _tid()) or {}
    if appearance:
        branding = {**branding, "appearance": appearance}
    return branding


@router.get("/tenants/resolve")
@limiter.limit("30/minute")
def resolve_tenant_public(request: Request, slug: str, db: Session = Depends(get_db)):
    """Pre-auth workspace lookup for mobile login (branding only — no CRM data)."""
    from app.services.tenant_resolve import is_valid_tenant_slug, load_tenant_by_slug

    s = (slug or "").strip().lower()
    if not is_valid_tenant_slug(s):
        raise HTTPException(status_code=400, detail="Invalid workspace slug")
    info = load_tenant_by_slug(db, s)
    if not info or info.status == "suspended":
        raise HTTPException(status_code=404, detail="Workspace not found")
    branding = settings_crud.get_crm_branding_settings(db, info.id) or {}
    return {
        "slug": info.slug,
        "name": info.name,
        "status": info.status,
        "applicationName": branding.get("applicationName") or branding.get("application_name") or info.name,
        "applicationLogoUrl": branding.get("applicationLogoUrl") or branding.get("application_logo_url"),
        "faviconUrl": branding.get("faviconUrl") or branding.get("favicon_url"),
    }


def _tokens_equal(stored: str, provided: str) -> bool:
    a = str(stored or "").encode("utf-8")
    b = str(provided or "").strip().encode("utf-8")
    if not a or not b or len(a) != len(b):
        return False
    return secrets.compare_digest(a, b)


def _apply_respond(db: Session, quotation_id: str, token: str, action: str) -> tuple[bool, str, str]:
    _assert_quotations_module(db)
    row = db.get(Quotation, quotation_id)
    if not row or row.tenant_id != _tid():
        # Uniform not_found to avoid ID probing (L2)
        return False, "not_found", "Quotation not found."

    if not _tokens_equal(str(row.client_response_token or ""), token):
        return False, "not_found", "Quotation not found."

    st = row.status_code
    if st in ("Accepted", "Rejected"):
        return False, "conflict", "This quotation has already been accepted or declined."

    act = str(action).lower().strip()
    if act not in ("accept", "reject"):
        return False, "bad_action", "Invalid action."

    # Conditional update style: clear token only if still matches
    new_status = "Accepted" if act == "accept" else "Rejected"
    row.status_code = new_status
    row.client_responded_at = datetime.now(timezone.utc)
    row.client_response_action = new_status
    row.client_response_token = None
    db.commit()
    invalidate_list_cache(*tenant_list_keys("quotations"))
    return True, new_status, "Recorded successfully."


def _html_page(title: str, body: str, ok: bool) -> str:
    color = "#059669" if ok else "#b91c1c"
    safe_title = html.escape(title)
    return f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>{safe_title}</title></head>
<body style="font-family:system-ui,sans-serif;max-width:520px;margin:48px auto;padding:0 16px;">
<h1 style="color:{color};font-size:1.25rem;">{safe_title}</h1>
<div style="color:#334155;line-height:1.5">{body}</div>
</body></html>"""


def _confirm_page(quotation_id: str, action: str, token: str) -> str:
    act = str(action).lower().strip()
    label = "Accept this quotation" if act == "accept" else "Decline this quotation"
    qid = html.escape(quotation_id)
    tok = html.escape(str(token).strip())
    act_safe = html.escape(act)
    # Token in path (not query) for POST action URL — still redacted in access logs
    return _html_page(
        "Confirm response",
        f"""
<p>Please confirm your response for quotation <strong>{qid}</strong>.</p>
<form method="post" action="/api/public/quotations/{qid}/respond/{tok}">
  <input type="hidden" name="action" value="{act_safe}"/>
  <button type="submit" style="margin-top:12px;padding:10px 16px;background:#0f172a;color:#fff;border:0;border-radius:6px;cursor:pointer;">
    {html.escape(label)}
  </button>
</form>
<p style="margin-top:16px;font-size:0.875rem;color:#64748b;">This link does nothing until you confirm.</p>
""",
        True,
    )


def _load_for_confirm(db: Session, quotation_id: str, token: str):
    _assert_quotations_module(db)
    row = db.get(Quotation, quotation_id)
    if (
        not row
        or row.tenant_id != _tid()
        or not _tokens_equal(str(row.client_response_token or ""), token)
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")
    if row.status_code in ("Accepted", "Rejected"):
        return None, HTMLResponse(
            _html_page("Already responded", "This quotation has already been accepted or declined.", False),
            status_code=409,
        )
    return row, None


@router.get("/quotations/{quotation_id}/respond/{token}", response_class=HTMLResponse)
@limiter.limit(lambda: get_settings().rate_limit_public_respond)
def respond_quotation_get_path(
    request: Request,
    quotation_id: str,
    token: str,
    action: str = "accept",
    db: Session = Depends(get_db),
):
    """Confirm page — token in path (not query). Does not mutate."""
    _, early = _load_for_confirm(db, quotation_id, token)
    if early is not None:
        return early
    act = str(action).lower().strip()
    if act not in ("accept", "reject"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid action.")
    return HTMLResponse(_confirm_page(quotation_id, act, token))


@router.post("/quotations/{quotation_id}/respond/{token}")
@limiter.limit(lambda: get_settings().rate_limit_public_respond)
async def respond_quotation_post_path(
    request: Request,
    quotation_id: str,
    token: str,
    db: Session = Depends(get_db),
):
    content_type = (request.headers.get("content-type") or "").lower()
    if "application/json" in content_type:
        data = await request.json()
        action = str(data.get("action") or "")
        wants_html = False
    else:
        form = await request.form()
        action = str(form.get("action") or "")
        wants_html = True

    return _respond_result(db, quotation_id, token, action, wants_html)


# Legacy query-token GET → redirect to path form (drops token from query string long-term)
@router.get("/quotations/{quotation_id}/respond", response_class=HTMLResponse)
@limiter.limit(lambda: get_settings().rate_limit_public_respond)
def respond_quotation_get_legacy(
    request: Request,
    quotation_id: str,
    action: str = "accept",
    token: str = "",
    db: Session = Depends(get_db),
):
    if not token:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")
    # 302 to path-based URL so Referer/logs prefer the new shape
    act = str(action).lower().strip() or "accept"
    url = f"/api/public/quotations/{quotation_id}/respond/{token}?action={act}"
    return RedirectResponse(url=url, status_code=302)


@router.post("/quotations/{quotation_id}/respond")
@limiter.limit(lambda: get_settings().rate_limit_public_respond)
async def respond_quotation_post_legacy(
    request: Request,
    quotation_id: str,
    db: Session = Depends(get_db),
):
    """Legacy JSON body still accepts token in body for SPA/email clients mid-migrate."""
    content_type = (request.headers.get("content-type") or "").lower()
    if "application/json" in content_type:
        data = await request.json()
        body = QuoteRespondRequest.model_validate(data)
        return _respond_result(db, quotation_id, body.token, body.action, False)
    form = await request.form()
    token = str(form.get("token") or "")
    action = str(form.get("action") or "")
    return _respond_result(db, quotation_id, token, action, True)


def _respond_result(db: Session, quotation_id: str, token: str, action: str, wants_html: bool):
    ok, code, msg = _apply_respond(db, quotation_id, token, action)
    if ok:
        if wants_html:
            title = "Quotation accepted" if code == "Accepted" else "Quotation declined"
            return HTMLResponse(
                _html_page(title, f"{html.escape(msg)} Status is now <strong>{html.escape(code)}</strong>.", True)
            )
        return {"ok": True, "status": code}

    if code == "not_found":
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=msg)
    if code == "conflict":
        if wants_html:
            return HTMLResponse(_html_page("Already responded", html.escape(msg), False), status_code=409)
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=msg)
    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=msg)
