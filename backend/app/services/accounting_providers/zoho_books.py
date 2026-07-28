"""Zoho Books adapter — OAuth + Books API."""
from __future__ import annotations

import logging
from typing import Any

import httpx

from app.services.accounting_providers.base import SyncResult

_log = logging.getLogger(__name__)

DC_ACCOUNTS = {
    "in": "https://accounts.zoho.in",
    "com": "https://accounts.zoho.com",
    "eu": "https://accounts.zoho.eu",
}
DC_API = {
    "in": "https://www.zohoapis.in/books/v3",
    "com": "https://www.zohoapis.com/books/v3",
    "eu": "https://www.zohoapis.eu/books/v3",
}


class ZohoBooksAdapter:
    provider = "zoho_books"

    def __init__(
        self,
        *,
        access_token: str | None,
        refresh_token: str | None = None,
        org_id: str | None,
        data_center: str | None,
        mappings: dict | None,
        on_tokens_refreshed=None,
        client_id: str | None = None,
        client_secret: str | None = None,
    ):
        self.access_token = (access_token or "").strip()
        self.refresh_token = (refresh_token or "").strip()
        self.org_id = (org_id or "").strip()
        self.data_center = (data_center or "in").strip().lower()
        if self.data_center not in DC_API:
            self.data_center = "in"
        self.mappings = mappings or {}
        self.on_tokens_refreshed = on_tokens_refreshed
        self.client_id = client_id or ""
        self.client_secret = client_secret or ""

    def healthcheck(self) -> dict[str, Any]:
        ok = bool(self.access_token and self.org_id)
        return {
            "ok": ok,
            "provider": self.provider,
            "dataCenter": self.data_center,
            "detail": None if ok else "Connect OAuth and set orgId",
        }

    def _api(self) -> str:
        return DC_API[self.data_center]

    def _accounts(self) -> str:
        return DC_ACCOUNTS[self.data_center]

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Zoho-oauthtoken {self.access_token}",
            "Content-Type": "application/json",
        }

    def _params(self) -> dict[str, str]:
        return {"organization_id": self.org_id}

    def _request(self, method: str, path: str, *, json_body: dict | None = None) -> dict[str, Any]:
        self._require()
        url = f"{self._api()}{path}"
        with httpx.Client(timeout=30.0) as client:
            r = client.request(
                method, url, headers=self._headers(), params=self._params(), json=json_body
            )
            if r.status_code == 401 and self.refresh_token and self.client_id:
                self._refresh(client)
                r = client.request(
                    method, url, headers=self._headers(), params=self._params(), json=json_body
                )
            if r.status_code >= 400:
                raise RuntimeError(f"Zoho {method} {path} → {r.status_code}: {r.text[:500]}")
            return r.json() if r.content else {}

    def _refresh(self, client: httpx.Client) -> None:
        r = client.post(
            f"{self._accounts()}/oauth/v2/token",
            params={
                "refresh_token": self.refresh_token,
                "client_id": self.client_id,
                "client_secret": self.client_secret,
                "grant_type": "refresh_token",
            },
        )
        if r.status_code >= 400:
            raise RuntimeError(f"Zoho token refresh failed: {r.status_code} {r.text[:300]}")
        data = r.json()
        self.access_token = data.get("access_token") or self.access_token
        if self.on_tokens_refreshed:
            self.on_tokens_refreshed(self.access_token, self.refresh_token)

    def upsert_customer(self, payload: dict[str, Any], *, remote_id: str | None) -> SyncResult:
        name = str(payload.get("companyName") or payload.get("clientName") or payload.get("id") or "Customer")
        body: dict[str, Any] = {
            "contact_name": name[:200],
            "contact_type": "customer",
            "company_name": str(payload.get("companyName") or name)[:200],
        }
        if self.data_center == "in" and payload.get("gstTaxId"):
            body["gst_no"] = str(payload["gstTaxId"])
        if remote_id:
            data = self._request("PUT", f"/contacts/{remote_id}", json_body=body)
        else:
            data = self._request("POST", "/contacts", json_body=body)
        contact = data.get("contact") or {}
        rid = str(contact.get("contact_id") or remote_id or "")
        if not rid:
            raise RuntimeError("Zoho contact response missing contact_id")
        return SyncResult(remote_id=rid, meta={"contactName": contact.get("contact_name")})

    def upsert_invoice(self, payload: dict[str, Any], *, remote_id: str | None) -> SyncResult:
        customer_id = payload.get("remoteCustomerId")
        if not customer_id:
            raise RuntimeError("Zoho invoice requires remoteCustomerId")
        line_items = []
        for ln in payload.get("lines") or []:
            line_items.append(
                {
                    "name": str(ln.get("description") or "Freight")[:200],
                    "rate": float(ln.get("price") or 0),
                    "quantity": float(ln.get("quantity") or 1),
                    "tax_percentage": float(ln.get("taxPercent") or 0),
                }
            )
        if not line_items:
            line_items.append(
                {
                    "name": "Invoice",
                    "rate": float(payload.get("totalAmount") or 0),
                    "quantity": 1,
                }
            )
        body: dict[str, Any] = {
            "customer_id": str(customer_id),
            "invoice_number": str(payload.get("invoiceId") or payload.get("id") or "")[:50],
            "date": str(payload.get("date") or "")[:10] or None,
            "line_items": line_items,
        }
        body = {k: v for k, v in body.items() if v is not None}
        if remote_id:
            data = self._request("PUT", f"/invoices/{remote_id}", json_body=body)
        else:
            data = self._request("POST", "/invoices", json_body=body)
        inv = data.get("invoice") or {}
        rid = str(inv.get("invoice_id") or remote_id or "")
        if not rid:
            raise RuntimeError("Zoho invoice response missing invoice_id")
        return SyncResult(remote_id=rid, meta={"invoiceNumber": inv.get("invoice_number")})

    def record_payment(self, payload: dict[str, Any], *, remote_id: str | None) -> SyncResult:
        if remote_id:
            return SyncResult(remote_id=remote_id, meta={"skipped": "already_synced"})
        customer_id = payload.get("remoteCustomerId")
        invoice_id = payload.get("remoteInvoiceId")
        amount = float(payload.get("amount") or payload.get("paidAmount") or 0)
        if not customer_id or not invoice_id:
            raise RuntimeError("Zoho payment requires remoteCustomerId and remoteInvoiceId")
        body = {
            "customer_id": str(customer_id),
            "payment_mode": "others",
            "amount": amount,
            "invoices": [{"invoice_id": str(invoice_id), "amount_applied": amount}],
        }
        data = self._request("POST", "/customerpayments", json_body=body)
        pay = data.get("payment") or data.get("customerpayment") or {}
        rid = str(pay.get("payment_id") or "")
        if not rid:
            raise RuntimeError("Zoho payment response missing payment_id")
        return SyncResult(remote_id=rid, meta={"amount": amount})

    def _require(self) -> None:
        if not self.access_token or not self.org_id:
            raise RuntimeError("Zoho Books not connected (missing access token or orgId)")
