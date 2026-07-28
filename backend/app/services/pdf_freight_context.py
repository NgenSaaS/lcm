"""CRM data shaping for freight invoice / BL documents (HTML → PDF path)."""
from __future__ import annotations

import base64
import re
from dataclasses import dataclass
from decimal import Decimal
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Client, Enquiry, Quotation

SERVICE_LABEL = {"air": "AIR", "sea": "SEA", "road": "ROAD", "multimodal": "MULTIMODAL"}
SHIP_LABEL = {"import": "IMPORT", "export": "EXPORT", "domestic": "DOMESTIC"}

INVOICE_VARIANT_KEYS = frozenset(
    {
        "air_export",
        "sea_export",
        "air_import",
        "sea_import",
        "road_export",
        "road_import",
        "multimodal_export",
        "multimodal_import",
    }
)


@dataclass
class BrandingDoc:
    logo_url: str | None
    header: str | None


def fetch_url_bytes(url: str) -> bytes | None:
    u = (url or "").strip()
    if not u:
        return None
    try:
        with httpx.Client(timeout=15.0, follow_redirects=True) as c:
            r = c.get(u)
            r.raise_for_status()
            return r.content
    except Exception:
        return None


def image_bytes_to_data_uri(b: bytes) -> str | None:
    if not b:
        return None
    head = b.lstrip()
    if head.startswith(b"\xef\xbb\xbf"):
        head = head[3:]
    if head.startswith(b"<svg") or head.startswith(b"<?xml"):
        mime = "image/svg+xml"
    elif b.startswith(b"\x89PNG"):
        mime = "image/png"
    elif b.startswith(b"\xff\xd8\xff"):
        mime = "image/jpeg"
    elif len(b) >= 12 and b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        mime = "image/webp"
    elif head.startswith((b"GIF87a", b"GIF89a")):
        mime = "image/gif"
    else:
        mime = "image/png"
    return f"data:{mime};base64,{base64.standard_b64encode(b).decode('ascii')}"


def truncate_text(s: str, max_len: int) -> str:
    t = " ".join((s or "").split())
    if len(t) <= max_len:
        return t
    return t[: max_len - 1] + "…"


def money_plain(n: float) -> str:
    return f"{Decimal(str(n)):.2f}".replace(",", "")


def money_comma(n: float) -> str:
    ip, _, fp = f"{Decimal(str(n)):.2f}".partition(".")
    ip2 = ",".join([ip[max(i - 3, 0) : i] for i in range(len(ip), 0, -3)][::-1])
    return f"{ip2}.{fp}"


def invoice_line_rollups(item: dict[str, Any]) -> tuple[float, float, float, float]:
    qty = float(item.get("quantity") or 0)
    price = float(item.get("price") or 0)
    pct_raw = item.get("taxPercent")
    if pct_raw is None:
        pct_raw = item.get("tax_percent")
    pct = float(pct_raw or 0)
    line = qty * price
    tax = line * (pct / 100.0)
    half = tax / 2.0
    return line, tax, half, half


_GSTIN_FIND_RE = re.compile(
    r"\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b",
    re.IGNORECASE,
)


def extract_gstin(text: str | None) -> str | None:
    """Return first GSTIN-shaped token from free text (uppercase), or None."""
    if not text:
        return None
    m = _GSTIN_FIND_RE.search(text.upper())
    return m.group(1).upper() if m else None


def gstin_state_code(gstin: str | None) -> str | None:
    g = (gstin or "").strip().upper()
    if len(g) >= 2 and g[:2].isdigit():
        return g[:2]
    return None


def resolve_tax_mode(*, seller_gstin: str | None, buyer_gstin: str | None) -> str:
    """Return ``igst`` when seller/buyer state codes differ; else ``cgst_sgst``."""
    ss = gstin_state_code(seller_gstin)
    bs = gstin_state_code(buyer_gstin)
    if ss and bs and ss != bs:
        return "igst"
    return "cgst_sgst"


def split_document_header(header: str | None) -> tuple[str, str]:
    """Split Settings documentHeader into letterhead vs bank block.

    Lines after a ``BANK:`` marker (case-insensitive, alone or prefix) become bank details.
    """
    raw = (header or "").strip()
    if not raw:
        return "", ""
    lines = raw.splitlines()
    bank_idx = None
    for i, line in enumerate(lines):
        s = line.strip()
        if s.upper() == "BANK:" or s.upper().startswith("BANK:"):
            bank_idx = i
            break
    if bank_idx is None:
        return raw, ""
    letter = "\n".join(lines[:bank_idx]).strip()
    bank_lines = lines[bank_idx:]
    if bank_lines:
        first = bank_lines[0].strip()
        if first.upper().startswith("BANK:"):
            rest = first[5:].strip()
            bank_lines = ([rest] if rest else []) + bank_lines[1:]
    bank = "\n".join(x for x in bank_lines if str(x).strip()).strip()
    return letter, bank


def letterhead_company_name(header_text: str | None) -> str:
    letter, _ = split_document_header(header_text)
    for line in (letter or "").splitlines():
        t = line.strip()
        if t and not t.upper().startswith("GSTIN"):
            return t
    return "Authorised signatory"


def shipper_lines_for_documents(
    enquiry: Enquiry | None, client: Client | None, inv: dict[str, Any]
) -> list[str]:
    """Cargo interest / shipper (client), not the forwarder letterhead."""
    lines: list[str] = []
    if client:
        name = (client.company_name or client.client_name or "").strip()
        if name:
            lines.append(name)
        addr = (client.address or "").strip()
        if addr:
            lines.extend([x.strip() for x in addr.splitlines() if x.strip()][:4])
        gst = (client.gst_tax_id or "").strip()
        if gst:
            lines.append(f"GSTIN: {gst}")
    if not lines and enquiry:
        cc = (enquiry.customer_company_name or "").strip()
        if cc:
            lines.append(cc)
    if not lines:
        bill = str(inv.get("billingAddress") or "").strip()
        if bill:
            lines.extend([x.strip() for x in bill.splitlines() if x.strip()][:5])
    return lines or ["—"]


def bill_to_lines_for_documents(client: Client | None, inv: dict[str, Any]) -> list[str]:
    bill_lines = [x.strip() for x in str(inv.get("billingAddress") or "").splitlines() if x.strip()]
    if not bill_lines and client:
        name = (client.company_name or client.client_name or "").strip()
        if name:
            bill_lines.append(name)
        addr = (client.address or "").strip()
        if addr:
            bill_lines.extend([x.strip() for x in addr.splitlines() if x.strip()][:4])
    gst = (client.gst_tax_id if client else None) or ""
    gst = str(gst).strip()
    if gst and not any("GSTIN" in x.upper() for x in bill_lines):
        bill_lines.append(f"GSTIN: {gst}")
    return bill_lines or ["—"]


def amount_in_words(amount: float, currency: str) -> str:
    cur = (currency or "USD").strip().upper()
    try:
        from num2words import num2words

        whole = int(round(amount))
        w = num2words(whole, lang="en_IN")
        title = " ".join(x.capitalize() for x in (w.replace("-", " ").split()))
        return f"{cur} {title} Only"
    except Exception:
        return f"{cur} {money_comma(amount)} Only"


def resolve_invoice_variant(enquiry: Enquiry | None) -> str:
    if enquiry is None:
        return "air_export"
    svc = (enquiry.service_type_code or "air").lower()
    if svc not in ("air", "sea", "road", "multimodal"):
        svc = "air"
    st = (enquiry.shipment_type_code or "export").lower()
    if st not in ("import", "export", "domestic"):
        st = "export"
    # Domestic invoices use export-layout labels
    if st == "domestic":
        st = "export"
    key = f"{svc}_{st}"
    if key not in INVOICE_VARIANT_KEYS:
        return "air_export"
    return key


def resolve_transport_doc_kind(enquiry: Enquiry | None) -> str:
    """Default transport document kind for downloads (bl / awb / cmr)."""
    if enquiry is None:
        return "bl"
    svc = (enquiry.service_type_code or "sea").lower()
    if svc == "air":
        return "awb"
    if svc == "road":
        return "cmr"
    if svc == "multimodal":
        return "bl"  # multimodal transport document / MTD
    return "bl"


def shipment_mode_label(variant_key: str) -> str:
    parts = variant_key.split("_")
    if len(parts) != 2:
        return variant_key.upper()
    a = SERVICE_LABEL.get(parts[0], parts[0].upper())
    b = SHIP_LABEL.get(parts[1], parts[1].upper())
    return f"{a} {b}"


def consignee_lines_for_documents(
    enquiry: Enquiry | None, client: Client | None, inv: dict[str, Any]
) -> list[str]:
    lines: list[str] = []
    if enquiry:
        name = (enquiry.customer_company_name or "").strip()
        if name:
            lines.append(name)
        cp = (enquiry.contact_person or "").strip()
        if cp:
            lines.append(f"Attn: {cp}")
        da = (enquiry.delivery_address or "").strip()
        if da:
            lines.extend([ln.strip() for ln in da.splitlines() if ln.strip()])
        route = ", ".join(
            str(x).strip()
            for x in (enquiry.dest_city, enquiry.dest_state, enquiry.dest_country_code)
            if x and str(x).strip()
        )
        if route:
            merged = ", ".join(lines)
            if route not in merged:
                lines.append(route)
    if not lines and client:
        nm = (client.company_name or client.client_name or "").strip()
        if nm:
            lines.append(nm)
        addr_bits = [
            x.strip()
            for x in ([client.address, client.city, client.state] if client else [])
            if x and str(x).strip()
        ]
        if addr_bits:
            lines.append(" ".join(addr_bits))
    bill = str(inv.get("billingAddress") or "").strip()
    if bill:
        existing = "\n".join(lines).lower()
        for ln in bill.splitlines():
            t = ln.strip()
            if t and t.lower() not in existing:
                lines.append(t)
                if len(lines) >= 10:
                    break
    trimmed = [truncate_text(x, 120) for x in lines[:10]]
    deduped: list[str] = []
    prev_low = ""
    for x in trimmed:
        low = x.strip().lower()
        if not low or low == prev_low:
            continue
        deduped.append(x)
        prev_low = low
    return deduped if deduped else ["—"]


def enquiry_context_lines(enquiry: Enquiry | None, client: Client | None, inv: dict[str, Any]) -> dict[str, str]:
    cc = ""
    addr = ""
    if client:
        cc = client.company_name or client.client_name or ""
        addr = " ".join(x for x in [client.address, client.city, client.state] if x).strip()

    billing = inv.get("billingAddress") or ""
    commodity = ""
    pol = ""
    pod = ""
    weight = ""
    pkgs = ""
    mawb = ""
    carrier = ""
    flight = ""

    place_of_receipt = ""
    place_of_delivery = ""
    if enquiry:
        commodity = enquiry.commodity_description or ""
        pol = enquiry.route_pol_text or (
            ", ".join(x for x in [enquiry.origin_city, enquiry.origin_country_code] if x)
            or enquiry.origin_city
            or ""
        )
        pod = enquiry.route_pod_text or (
            ", ".join(x for x in [enquiry.dest_city, enquiry.dest_country_code] if x)
            or enquiry.dest_city
            or ""
        )
        pa = (enquiry.pickup_address or "").strip()
        if pa:
            place_of_receipt = truncate_text(pa.splitlines()[0], 200)
        if not place_of_receipt:
            place_of_receipt = (
                ", ".join(x for x in [enquiry.origin_city, enquiry.origin_country_code] if x)
                or (enquiry.origin_city or "")
                or pol
            )
        da = (enquiry.delivery_address or "").strip()
        if da:
            place_of_delivery = truncate_text(da.splitlines()[0], 200)
        if not place_of_delivery:
            place_of_delivery = (
                ", ".join(x for x in [enquiry.dest_city, enquiry.dest_country_code] if x)
                or (enquiry.dest_city or "")
                or pod
            )
        if enquiry.gross_weight_kg:
            weight = f"{money_plain(float(enquiry.gross_weight_kg))} KGS"
        pkgs_val = enquiry.num_packages
        if pkgs_val:
            pkgs = f"{pkgs_val} PKGS"
        mawb = enquiry.air_iata_code or enquiry.linked_booking_id or ""
        carrier = enquiry.air_preferred_airline or enquiry.sea_shipping_line_preference or ""
        flight = ""
        if not cc:
            cc = enquiry.customer_company_name or ""

    return {
        "consignee_company": cc,
        "consignee_addr": addr,
        "billing": billing,
        "commodity": commodity,
        "pol": pol,
        "pod": pod,
        "place_of_receipt": place_of_receipt,
        "place_of_delivery": place_of_delivery,
        "weight": weight,
        "pkgs": pkgs,
        "mawb": mawb,
        "carrier": carrier,
        "flight": flight,
    }


def load_enquiry_for_invoice(db: Session, inv: dict[str, Any]) -> Enquiry | None:
    qref = (inv.get("quoteId") or "").strip()
    if not qref:
        return None
    q = db.get(Quotation, qref)
    if not q:
        q = db.scalars(select(Quotation).where(Quotation.quote_id == qref).limit(1)).first()
    if not q or not q.enquiry_id:
        return None
    return db.get(Enquiry, q.enquiry_id)
