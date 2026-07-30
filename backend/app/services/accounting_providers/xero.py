"""Xero Accounting API adapter — OAuth2 + Contacts / ACCREC Invoices / Payments."""
from __future__ import annotations

import logging
from typing import Any, Callable

import httpx

from app.services.accounting_providers.base import SyncResult

_log = logging.getLogger(__name__)

XERO_API = "https://api.xero.com/api.xro/2.0"
XERO_IDENTITY = "https://identity.xero.com"
XERO_CONNECTIONS = "https://api.xero.com/connections"
ALLOWED_HOSTS = frozenset(
    {
        "api.xero.com",
        "identity.xero.com",
        "login.xero.com",
    }
)


class XeroAdapter:
    provider = "xero"

    def __init__(
        self,
        *,
        access_token: str | None,
        refresh_token: str | None = None,
        org_id: str | None = None,
        mappings: dict | None = None,
        on_tokens_refreshed: Callable[[str, str], None] | None = None,
        client_id: str | None = None,
        client_secret: str | None = None,
        idempotency_key: str | None = None,
    ):
        self.access_token = (access_token or "").strip()
        self.refresh_token = (refresh_token or "").strip()
        self.org_id = (org_id or "").strip()  # Xero tenantId
        self.mappings = mappings or {}
        self.on_tokens_refreshed = on_tokens_refreshed
        self.client_id = client_id or ""
        self.client_secret = client_secret or ""
        self.idempotency_key = (idempotency_key or "").strip() or None

    def healthcheck(self) -> dict[str, Any]:
        if not (self.access_token and self.org_id):
            return {
                "ok": False,
                "provider": self.provider,
                "detail": "Connect OAuth and ensure Xero tenant (orgId) is set",
            }
        try:
            data = self._request("GET", "/Organisation")
            orgs = data.get("Organisations") or []
            name = orgs[0].get("Name") if orgs else None
            mapping_err = self._validate_mappings(live=True)
            if mapping_err:
                return {
                    "ok": False,
                    "provider": self.provider,
                    "organisation": name,
                    "detail": mapping_err,
                }
            return {
                "ok": True,
                "provider": self.provider,
                "organisation": name,
                "orgId": self.org_id,
                "detail": None,
            }
        except Exception as exc:
            return {"ok": False, "provider": self.provider, "detail": str(exc)[:400]}

    def upsert_customer(self, payload: dict[str, Any], *, remote_id: str | None) -> SyncResult:
        name = str(
            payload.get("companyName") or payload.get("clientName") or payload.get("id") or "Customer"
        )[:255]
        contact: dict[str, Any] = {"Name": name}
        if remote_id:
            contact["ContactID"] = remote_id
        if payload.get("gstTaxId"):
            contact["TaxNumber"] = str(payload["gstTaxId"])[:50]
        email = payload.get("email") or payload.get("clientEmail")
        if email:
            contact["EmailAddress"] = str(email)[:255]
        body = {"Contacts": [contact]}
        data = self._request("POST", "/Contacts", json_body=body)
        contacts = data.get("Contacts") or []
        if not contacts:
            raise RuntimeError("Xero Contacts response empty")
        c0 = contacts[0]
        rid = str(c0.get("ContactID") or remote_id or "")
        if not rid:
            raise RuntimeError("Xero contact missing ContactID")
        return SyncResult(remote_id=rid, meta={"name": c0.get("Name"), "status": c0.get("ContactStatus")})

    def upsert_invoice(self, payload: dict[str, Any], *, remote_id: str | None) -> SyncResult:
        customer_id = payload.get("remoteCustomerId")
        if not customer_id:
            raise RuntimeError("Xero invoice requires remoteCustomerId")
        currency = str(payload.get("currency") or "USD").strip().upper()
        if not currency or len(currency) != 3:
            raise RuntimeError(f"Unsupported currency code for Xero: {currency!r}")

        sales_code = (self.mappings.get("salesAccount") or "").strip()
        tax_type = (self.mappings.get("defaultTaxType") or "").strip() or None
        has_tax = any(float(ln.get("taxPercent") or 0) for ln in (payload.get("lines") or []))
        if has_tax and not tax_type:
            raise RuntimeError(
                "Xero defaultTaxType mapping required when invoice lines have taxPercent"
            )

        line_items: list[dict[str, Any]] = []
        for ln in payload.get("lines") or []:
            item: dict[str, Any] = {
                "Description": str(ln.get("description") or "Freight")[:4000],
                "Quantity": float(ln.get("quantity") or 1),
                "UnitAmount": float(ln.get("price") or 0),
            }
            if sales_code:
                item["AccountCode"] = sales_code
            pct = float(ln.get("taxPercent") or 0)
            if tax_type:
                item["TaxType"] = tax_type
            elif pct == 0:
                item["TaxType"] = "NONE"
            line_items.append(item)
        if not line_items:
            item = {
                "Description": "Invoice",
                "Quantity": 1,
                "UnitAmount": float(payload.get("totalAmount") or 0),
            }
            if sales_code:
                item["AccountCode"] = sales_code
            item["TaxType"] = tax_type or "NONE"
            line_items.append(item)

        status = "AUTHORISED" if sales_code else "DRAFT"
        inv: dict[str, Any] = {
            "Type": "ACCREC",
            "Contact": {"ContactID": str(customer_id)},
            "LineItems": line_items,
            "CurrencyCode": currency,
            "Status": status,
            "Reference": str(payload.get("invoiceId") or payload.get("id") or "")[:255],
            "LineAmountTypes": "Exclusive",
        }
        if remote_id:
            inv["InvoiceID"] = remote_id
        date = str(payload.get("date") or "")[:10]
        if date:
            inv["Date"] = date
            inv["DueDate"] = date

        data = self._request("POST", "/Invoices", json_body={"Invoices": [inv]})
        invoices = data.get("Invoices") or []
        if not invoices:
            raise RuntimeError("Xero Invoices response empty")
        i0 = invoices[0]
        rid = str(i0.get("InvoiceID") or remote_id or "")
        if not rid:
            raise RuntimeError("Xero invoice missing InvoiceID")
        return SyncResult(
            remote_id=rid,
            meta={
                "invoiceNumber": i0.get("InvoiceNumber"),
                "status": i0.get("Status"),
                "currency": i0.get("CurrencyCode"),
            },
        )

    def record_payment(self, payload: dict[str, Any], *, remote_id: str | None) -> SyncResult:
        if remote_id:
            return SyncResult(remote_id=remote_id, meta={"skipped": "already_synced"})
        invoice_id = payload.get("remoteInvoiceId")
        amount = float(payload.get("amount") or payload.get("paidAmount") or 0)
        if not invoice_id:
            raise RuntimeError("Xero payment requires remoteInvoiceId")
        if amount <= 0:
            raise RuntimeError("Xero payment amount must be > 0")
        bank = (self.mappings.get("bankAccount") or "").strip()
        if not bank:
            raise RuntimeError("Xero bankAccount mapping (Account Code) is required for payments")

        pay: dict[str, Any] = {
            "Invoice": {"InvoiceID": str(invoice_id)},
            "Account": {"Code": bank},
            "Amount": amount,
        }
        currency = payload.get("currency")
        if currency:
            pay["CurrencyCode"] = str(currency).strip().upper()
        data = self._request("POST", "/Payments", json_body={"Payments": [pay]})
        payments = data.get("Payments") or []
        if not payments:
            raise RuntimeError("Xero Payments response empty")
        p0 = payments[0]
        rid = str(p0.get("PaymentID") or "")
        if not rid:
            raise RuntimeError("Xero payment missing PaymentID")
        return SyncResult(remote_id=rid, meta={"amount": amount, "status": p0.get("Status")})

    def revoke_tokens(self) -> None:
        """Best-effort revoke refresh token at Xero identity."""
        if not (self.refresh_token and self.client_id and self.client_secret):
            return
        try:
            with httpx.Client(timeout=20.0) as client:
                client.post(
                    f"{XERO_IDENTITY}/connect/revocation",
                    data={"token": self.refresh_token},
                    auth=(self.client_id, self.client_secret),
                    headers={"Content-Type": "application/x-www-form-urlencoded"},
                )
        except Exception:
            _log.debug("Xero token revoke failed", exc_info=True)

    def _validate_mappings(self, *, live: bool) -> str | None:
        sales = (self.mappings.get("salesAccount") or "").strip()
        bank = (self.mappings.get("bankAccount") or "").strip()
        if not sales:
            return "Map salesAccount (Xero Account Code) before live sync"
        if live and sales:
            try:
                data = self._request("GET", f"/Accounts?where=Code==\"{sales}\"")
                if not (data.get("Accounts") or []):
                    return f"salesAccount code {sales!r} not found in Xero"
            except Exception as exc:
                return f"Account validation failed: {exc}"[:300]
        if bank and live:
            try:
                data = self._request("GET", f"/Accounts?where=Code==\"{bank}\"")
                if not (data.get("Accounts") or []):
                    return f"bankAccount code {bank!r} not found in Xero"
            except Exception as exc:
                return f"Bank account validation failed: {exc}"[:300]
        return None

    def _headers(self, *, idempotency: bool = False) -> dict[str, str]:
        h = {
            "Authorization": f"Bearer {self.access_token}",
            "Xero-tenant-id": self.org_id,
            "Accept": "application/json",
            "Content-Type": "application/json",
        }
        if idempotency and self.idempotency_key:
            h["Idempotency-Key"] = self.idempotency_key[:128]
        return h

    def _request(
        self, method: str, path: str, *, json_body: dict | None = None
    ) -> dict[str, Any]:
        self._require()
        url = f"{XERO_API}{path}"
        use_idem = method.upper() == "POST" and json_body is not None
        with httpx.Client(timeout=45.0) as client:
            r = client.request(
                method, url, headers=self._headers(idempotency=use_idem), json=json_body
            )
            if r.status_code == 401 and self.refresh_token and self.client_id:
                self._refresh(client)
                r = client.request(
                    method, url, headers=self._headers(idempotency=use_idem), json=json_body
                )
            if r.status_code == 429:
                retry_after = r.headers.get("Retry-After") or "60"
                raise RuntimeError(f"Xero rate limited (Retry-After={retry_after}): {r.text[:200]}")
            if r.status_code >= 400:
                raise RuntimeError(f"Xero {method} {path} → {r.status_code}: {r.text[:500]}")
            return r.json() if r.content else {}

    def _refresh(self, client: httpx.Client) -> None:
        r = client.post(
            f"{XERO_IDENTITY}/connect/token",
            data={
                "grant_type": "refresh_token",
                "refresh_token": self.refresh_token,
            },
            auth=(self.client_id, self.client_secret),
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )
        if r.status_code >= 400:
            raise RuntimeError(f"Xero token refresh failed: {r.status_code} {r.text[:300]}")
        data = r.json()
        self.access_token = data.get("access_token") or self.access_token
        if data.get("refresh_token"):
            self.refresh_token = data["refresh_token"]
        if self.on_tokens_refreshed:
            self.on_tokens_refreshed(self.access_token, self.refresh_token)

    def _require(self) -> None:
        if not self.access_token or not self.org_id:
            raise RuntimeError("Xero not connected (missing access token or orgId/tenantId)")
