"""Redact CRM records for client portal (read-only, single-client scope)."""
from __future__ import annotations

from copy import deepcopy
from typing import Any


def _drop_keys(d: dict[str, Any], *keys: str) -> dict[str, Any]:
    out = dict(d)
    for k in keys:
        out.pop(k, None)
    return out


def enquiry_for_portal(row: dict[str, Any]) -> dict[str, Any]:
    e = deepcopy(row)
    e.pop("pricingByUser", None)
    e.pop("assignedPricingUserIds", None)
    lines = e.get("lineItems")
    if isinstance(lines, list):
        e["lineItems"] = [
            {
                "id": li.get("id"),
                "description": li.get("description"),
                "quantity": li.get("quantity"),
            }
            for li in lines
            if isinstance(li, dict)
        ]
    return e


def quotation_for_portal(row: dict[str, Any]) -> dict[str, Any]:
    q = deepcopy(row)
    q.pop("clientResponseToken", None)
    return q


def invoice_for_portal(row: dict[str, Any]) -> dict[str, Any]:
    return deepcopy(row)


def enquiry_list_item(row: dict[str, Any]) -> dict[str, Any]:
    e = row
    return {
        "id": e.get("id"),
        "enquiryId": e.get("enquiryId"),
        "status": e.get("status"),
        "serviceType": e.get("serviceType"),
        "modeType": e.get("modeType"),
        "originCity": e.get("originCity"),
        "originCountry": e.get("originCountry"),
        "destCity": e.get("destCity"),
        "destCountry": e.get("destCountry"),
        "createdAt": e.get("createdAt"),
    }


def quotation_list_item(row: dict[str, Any]) -> dict[str, Any]:
    q = row
    return {
        "id": q.get("id"),
        "quoteId": q.get("quoteId"),
        "status": q.get("status"),
        "currency": q.get("currency"),
        "finalAmount": q.get("finalAmount"),
        "validUntil": q.get("validUntil"),
        "enquiryId": q.get("enquiryId"),
        "createdAt": q.get("createdAt"),
    }


def invoice_list_item(row: dict[str, Any]) -> dict[str, Any]:
    i = row
    return {
        "id": i.get("id"),
        "invoiceId": i.get("invoiceId"),
        "paymentStatus": i.get("paymentStatus"),
        "currency": i.get("currency"),
        "totalAmount": i.get("totalAmount"),
        "paidAmount": i.get("paidAmount"),
        "dueAmount": i.get("dueAmount"),
        "dueDate": i.get("dueDate"),
        "createdAt": i.get("createdAt"),
    }
