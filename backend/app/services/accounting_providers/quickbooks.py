"""QuickBooks Online adapter — OAuth tokens + Accounting API v3."""
from __future__ import annotations

import logging
from typing import Any

import httpx

from app.services.accounting_providers.base import SyncResult

_log = logging.getLogger(__name__)
QBO_BASE = "https://quickbooks.api.intuit.com"
QBO_SANDBOX = "https://sandbox-quickbooks.api.intuit.com"


class QuickBooksAdapter:
    provider = "quickbooks"

    def __init__(
        self,
        *,
        access_token: str | None,
        refresh_token: str | None = None,
        realm_id: str | None,
        mappings: dict | None,
        sandbox: bool = True,
        on_tokens_refreshed=None,
        client_id: str | None = None,
        client_secret: str | None = None,
    ):
        self.access_token = (access_token or "").strip()
        self.refresh_token = (refresh_token or "").strip()
        self.realm_id = (realm_id or "").strip()
        self.mappings = mappings or {}
        self.sandbox = sandbox
        self.on_tokens_refreshed = on_tokens_refreshed
        self.client_id = client_id or ""
        self.client_secret = client_secret or ""
        self._base = QBO_SANDBOX if sandbox else QBO_BASE

    def healthcheck(self) -> dict[str, Any]:
        ok = bool(self.access_token and self.realm_id)
        return {
            "ok": ok,
            "provider": self.provider,
            "sandbox": self.sandbox,
            "detail": None if ok else "Connect OAuth and set realmId (Intuit company id)",
        }

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self.access_token}",
            "Accept": "application/json",
            "Content-Type": "application/json",
        }

    def _url(self, path: str) -> str:
        return f"{self._base}/v3/company/{self.realm_id}/{path}"

    def _request(self, method: str, path: str, *, json_body: dict | None = None) -> dict[str, Any]:
        self._require()
        with httpx.Client(timeout=30.0) as client:
            r = client.request(method, self._url(path), headers=self._headers(), json=json_body)
            if r.status_code == 401 and self.refresh_token and self.client_id:
                self._refresh(client)
                r = client.request(method, self._url(path), headers=self._headers(), json=json_body)
            if r.status_code >= 400:
                raise RuntimeError(f"QBO {method} {path} → {r.status_code}: {r.text[:500]}")
            return r.json() if r.content else {}

    def _refresh(self, client: httpx.Client) -> None:
        import base64

        basic = base64.b64encode(f"{self.client_id}:{self.client_secret}".encode()).decode()
        r = client.post(
            "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer",
            data={
                "grant_type": "refresh_token",
                "refresh_token": self.refresh_token,
            },
            headers={
                "Authorization": f"Basic {basic}",
                "Accept": "application/json",
                "Content-Type": "application/x-www-form-urlencoded",
            },
        )
        if r.status_code >= 400:
            raise RuntimeError(f"QBO token refresh failed: {r.status_code} {r.text[:300]}")
        data = r.json()
        self.access_token = data.get("access_token") or self.access_token
        self.refresh_token = data.get("refresh_token") or self.refresh_token
        if self.on_tokens_refreshed:
            self.on_tokens_refreshed(self.access_token, self.refresh_token)

    def upsert_customer(self, payload: dict[str, Any], *, remote_id: str | None) -> SyncResult:
        display = (
            payload.get("companyName")
            or payload.get("clientName")
            or payload.get("id")
            or "Customer"
        )
        body: dict[str, Any] = {
            "DisplayName": str(display)[:500],
            "CompanyName": str(payload.get("companyName") or display)[:100],
        }
        if payload.get("gstTaxId"):
            body["PrimaryTaxIdentifier"] = str(payload["gstTaxId"])[:25]
        if remote_id:
            body["Id"] = remote_id
            # sparse update requires SyncToken — query first
            existing = self._request("GET", f"customer/{remote_id}")
            cust = existing.get("Customer") or {}
            body["SyncToken"] = cust.get("SyncToken", "0")
            data = self._request("POST", "customer?operation=update", json_body=body)
        else:
            data = self._request("POST", "customer", json_body=body)
        cust = data.get("Customer") or {}
        rid = str(cust.get("Id") or remote_id or "")
        if not rid:
            raise RuntimeError("QBO customer response missing Id")
        return SyncResult(remote_id=rid, meta={"displayName": cust.get("DisplayName")})

    def upsert_invoice(self, payload: dict[str, Any], *, remote_id: str | None) -> SyncResult:
        currency = str(payload.get("currency") or "USD").upper()
        if currency not in ("INR", "USD"):
            raise RuntimeError(f"QBO Phase 1 supports INR/USD only, got {currency}")
        customer_ref = payload.get("remoteCustomerId")
        if not customer_ref and payload.get("clientId"):
            # caller should have upserted customer; try DisplayName match skip — require remote
            pass
        lines_in = payload.get("lines") or []
        lines = []
        income = self.mappings.get("salesAccountRef") or self.mappings.get("salesAccount") or "1"
        for i, ln in enumerate(lines_in or [{"description": "Freight", "quantity": 1, "price": payload.get("totalAmount") or 0}]):
            amt = float(ln.get("price") or 0) * float(ln.get("quantity") or 1)
            lines.append(
                {
                    "DetailType": "SalesItemLineDetail",
                    "Amount": round(amt, 2),
                    "Description": str(ln.get("description") or "Line")[:4000],
                    "SalesItemLineDetail": {
                        "Qty": float(ln.get("quantity") or 1),
                        "UnitPrice": float(ln.get("price") or 0),
                        "ItemRef": {"value": str(self.mappings.get("itemRef") or "1")},
                    },
                }
            )
        if not lines:
            lines.append(
                {
                    "DetailType": "SalesItemLineDetail",
                    "Amount": float(payload.get("totalAmount") or 0),
                    "Description": "Invoice",
                    "SalesItemLineDetail": {
                        "Qty": 1,
                        "UnitPrice": float(payload.get("totalAmount") or 0),
                        "ItemRef": {"value": str(self.mappings.get("itemRef") or "1")},
                    },
                }
            )
        body: dict[str, Any] = {
            "DocNumber": str(payload.get("invoiceId") or payload.get("id") or "")[:21],
            "Line": lines,
            "CurrencyRef": {"value": currency},
        }
        if customer_ref:
            body["CustomerRef"] = {"value": str(customer_ref)}
        elif payload.get("companyName") or payload.get("clientName"):
            # Create with customer by name via nested — QBO needs CustomerRef; fail clearly
            raise RuntimeError("QBO invoice requires remoteCustomerId (upsert customer first)")
        if remote_id:
            existing = self._request("GET", f"invoice/{remote_id}")
            inv = existing.get("Invoice") or {}
            body["Id"] = remote_id
            body["SyncToken"] = inv.get("SyncToken", "0")
            data = self._request("POST", "invoice?operation=update", json_body=body)
        else:
            data = self._request("POST", "invoice", json_body=body)
        inv = data.get("Invoice") or {}
        rid = str(inv.get("Id") or remote_id or "")
        if not rid:
            raise RuntimeError("QBO invoice response missing Id")
        return SyncResult(remote_id=rid, meta={"docNumber": inv.get("DocNumber"), "incomeAcct": income})

    def record_payment(self, payload: dict[str, Any], *, remote_id: str | None) -> SyncResult:
        amount = float(payload.get("amount") or payload.get("paidAmount") or 0)
        inv_remote = payload.get("remoteInvoiceId")
        cust_remote = payload.get("remoteCustomerId")
        if not inv_remote or not cust_remote:
            raise RuntimeError("QBO payment requires remoteInvoiceId and remoteCustomerId")
        body = {
            "TotalAmt": amount,
            "CustomerRef": {"value": str(cust_remote)},
            "Line": [
                {
                    "Amount": amount,
                    "LinkedTxn": [{"TxnId": str(inv_remote), "TxnType": "Invoice"}],
                }
            ],
        }
        if remote_id:
            return SyncResult(remote_id=remote_id, meta={"skipped": "already_synced"})
        data = self._request("POST", "payment", json_body=body)
        pay = data.get("Payment") or {}
        rid = str(pay.get("Id") or "")
        if not rid:
            raise RuntimeError("QBO payment response missing Id")
        return SyncResult(remote_id=rid, meta={"totalAmt": amount})

    def _require(self) -> None:
        if not self.access_token or not self.realm_id:
            raise RuntimeError("QuickBooks not connected (missing access token or realmId)")
