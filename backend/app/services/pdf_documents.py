"""Freight invoice / BL PDFs: HTML built in Python + WeasyPrint (no Jinja2).

Layout/CSS live in ``pdf_html_engine``; ``document_templates/html/*.html.j2`` may be kept as reference.
Rendered HTML is converted to PDF server-side; Docker includes WeasyPrint system libraries.
"""
from __future__ import annotations

import os
import tempfile
from io import BytesIO
from pathlib import Path
from typing import Any

from sqlalchemy.orm import Session

from app.crud import invoice as invoice_crud
from app.crud import settings as settings_crud
from app.models import Client
from app.services import pdf_freight_context as fc

TEMPLATES_DIR = Path(__file__).resolve().parent.parent / "document_templates"
BL_SOURCE_PDF = TEMPLATES_DIR / "bl_template.pdf"

# API: valid variant query params — same HTML layout; label reflects enquiry mode.
INVOICE_FILES: dict[str, str] = {
    "air_export": "invoice",
    "sea_export": "invoice",
    "air_import": "invoice",
    "sea_import": "invoice",
}
BL_FILE = "bl_template.pdf"

# Backwards-compatible type for callers/tests
BrandingDoc = fc.BrandingDoc

DEFAULT_BANK_DETAILS = (
    "Configure bank / GST lines in CRM Settings (document header), or extend the invoice HTML "
    "builder in app.services.pdf_html_engine when you need fixed statutory text."
)

BL_LEGALESE = (
    "Taken in charge in apparently good condition for carriage as agreed, unless otherwise stated. "
    "The carrier undertakes performance of multimodal transport and assumes responsibility "
    "from the place of receipt to the place of delivery. One original of this MTD must be "
    "surrendered, duly endorsed, in exchange for delivery of the goods."
)


def _terms_page_pdf_bytes() -> bytes | None:
    """Single-page PDF: page 3 of ``bl_template.pdf`` (standard conditions). Uses PyMuPDF only."""
    if not BL_SOURCE_PDF.is_file():
        return None
    try:
        import fitz
    except ImportError:
        return None
    src: Any = None
    dst: Any = None
    try:
        src = fitz.open(str(BL_SOURCE_PDF))
        if len(src) < 3:
            return None
        dst = fitz.open()
        dst.insert_pdf(src, from_page=2, to_page=2)
        return dst.tobytes(deflate=True, garbage=3)
    except Exception:
        return None
    finally:
        if src is not None:
            src.close()
        if dst is not None:
            dst.close()


def merge_pdf_bytes(base: bytes, tail: bytes) -> bytes:
    """Append every page of ``tail`` after ``base`` (PyMuPDF)."""
    import fitz

    a = fitz.open(stream=base, filetype="pdf")
    b = fitz.open(stream=tail, filetype="pdf")
    try:
        a.insert_pdf(b)
        return a.tobytes(deflate=True, garbage=3)
    finally:
        a.close()
        b.close()


def build_invoice_pdf_bytes(
    db: Session,
    invoice_id: str,
    *,
    variant: str | None = None,
    branding: fc.BrandingDoc | None = None,
) -> bytes:
    inv = invoice_crud.get_invoice(db, invoice_id)
    if not inv:
        raise ValueError("invoice not found")
    enquiry = fc.load_enquiry_for_invoice(db, inv)
    vkey = variant or fc.resolve_invoice_variant(enquiry)
    if vkey not in INVOICE_FILES:
        vkey = "air_export"

    client = None
    cid = (inv.get("clientId") or "").strip()
    if cid:
        client = db.get(Client, cid)

    if branding is None:
        from app.services.branding_resolve import resolve_document_logo_url

        b = settings_crud.get_crm_branding_settings(db)
        branding = fc.BrandingDoc(
            logo_url=resolve_document_logo_url(b), header=b.get("documentHeader")
        )

    logo_uri = None
    lb = fc.fetch_url_bytes(branding.logo_url or "")
    if lb:
        logo_uri = fc.image_bytes_to_data_uri(lb)

    ctxmap = fc.enquiry_context_lines(enquiry, client, inv)
    bill_lines = [x.strip() for x in str(inv.get("billingAddress") or "").splitlines() if x.strip()]
    bill_to = "\n".join(bill_lines) if bill_lines else "—"
    consignee = "\n".join(fc.consignee_lines_for_documents(enquiry, client, inv))

    from datetime import datetime

    inv_date = str(inv.get("createdAt") or "").strip()[:10] or str(inv.get("dueDate") or "").strip()[:10]
    if not inv_date:
        inv_date = datetime.utcnow().strftime("%Y-%m-%d")

    items = list(inv.get("items") or [])
    cur = str(inv.get("currency") or "USD").upper()
    line_rows: list[dict[str, str]] = []
    subtotal = 0.0
    tax_sum = 0.0
    for i, it in enumerate(items[:20], start=1):
        line, tax, cg, sg = fc.invoice_line_rollups(it)
        subtotal += line
        tax_sum += tax
        tp = it.get("taxPercent")
        if tp is None:
            tp = it.get("tax_percent")
        sac = str(it.get("sac") or it.get("hsnSac") or it.get("hsn_sac") or "").strip() or "—"
        line_rows.append(
            {
                "no": str(i),
                "name": fc.truncate_text(str(it.get("name") or ""), 120),
                "sac": sac,
                "qty": fc.money_comma(float(it.get("quantity") or 0)),
                "curr": cur,
                "rate": fc.money_comma(float(it.get("price") or 0)),
                "taxable": fc.money_comma(line),
                "tax_pct": fc.money_plain(float(tp or 0)),
                "cgst": fc.money_comma(cg),
                "sgst": fc.money_comma(sg),
                "amount": fc.money_comma(line + tax),
            }
        )

    total = float(inv.get("totalAmount") or 0) or subtotal + tax_sum
    half = tax_sum / 2.0

    context = {
        "logo_data_uri": logo_uri,
        "variant_label": fc.shipment_mode_label(vkey),
        "reverse_charge": "No",
        "e_invoice_ref": "—",
        "bill_to": bill_to,
        "shipper": bill_to,
        "consignee": consignee,
        "invoice_no": str(inv.get("invoiceId") or invoice_id),
        "invoice_date": inv_date,
        "payment": str(inv.get("paymentMethod") or "—"),
        "shipment_mode": fc.shipment_mode_label(vkey),
        "mawb": ctxmap["mawb"] or "—",
        "hawb": "—",
        "igm": "—",
        "ex_rate": "1",
        "be_sb": "—",
        "carrier": ctxmap["carrier"] or "—",
        "flight": ctxmap["flight"] or "—",
        "pol": ctxmap["pol"] or "—",
        "pod": ctxmap["pod"] or "—",
        "etd": "—",
        "weight": ctxmap["weight"] or "—",
        "pkgs": ctxmap["pkgs"] or "—",
        "line_rows": line_rows,
        "subtotal": fc.money_comma(subtotal),
        "half_tax": fc.money_comma(half),
        "total": fc.money_comma(total),
        "amount_words": fc.amount_in_words(total, cur),
        "bank_details": DEFAULT_BANK_DETAILS,
        "footer_note": "This is a computer-generated tax invoice.",
    }

    from app.services.pdf_html_engine import html_to_pdf, render_invoice_html

    return html_to_pdf(render_invoice_html(context))


def build_bl_pdf_bytes(db: Session, invoice_id: str, *, branding: fc.BrandingDoc | None = None) -> bytes:
    inv = invoice_crud.get_invoice(db, invoice_id)
    if not inv:
        raise ValueError("invoice not found")
    enquiry = fc.load_enquiry_for_invoice(db, inv)
    client = None
    cid = (inv.get("clientId") or "").strip()
    if cid:
        client = db.get(Client, cid)

    if branding is None:
        from app.services.branding_resolve import resolve_document_logo_url

        b = settings_crud.get_crm_branding_settings(db)
        branding = fc.BrandingDoc(
            logo_url=resolve_document_logo_url(b), header=b.get("documentHeader")
        )

    logo_uri = None
    lb = fc.fetch_url_bytes(branding.logo_url or "")
    if lb:
        logo_uri = fc.image_bytes_to_data_uri(lb)

    hdr = (branding.header or "").strip() or "—"
    ctxmap = fc.enquiry_context_lines(enquiry, client, inv)
    shipper_lines = hdr.splitlines()[:8] if hdr else ["—"]
    shipper = "\n".join(shipper_lines)
    consignee = "\n".join(fc.consignee_lines_for_documents(enquiry, client, inv))
    notify_lines = [x.strip() for x in str(inv.get("billingAddress") or "").splitlines() if x.strip()][:8]
    notify = "\n".join(notify_lines) if notify_lines else "—"

    goods_bits = [
        ctxmap["commodity"] or "Goods as per commercial invoice.",
    ]
    if inv.get("invoiceId"):
        goods_bits.append(f"Ref. invoice {inv['invoiceId']}.")
    goods_bits.append(f"Packages: {ctxmap['pkgs'] or '—'} — Gross wt: {ctxmap['weight'] or '—'}")
    goods = "\n\n".join(goods_bits)

    first_sig = hdr.splitlines()[0].strip() if hdr else ""
    signatory = f"For {first_sig}" if first_sig else "Authorised signatory"

    por = (ctxmap.get("place_of_receipt") or "").strip() or (ctxmap.get("pol") or "—")
    pdl = (ctxmap.get("place_of_delivery") or "").strip() or (ctxmap.get("pod") or "—")
    html_ctx = {
        "copy_labels": ("ORIGINAL", "COPY NON-NEGOTIABLE"),
        "logo_data_uri": logo_uri,
        "bl_no": str(inv.get("invoiceId") or invoice_id),
        "shipper": shipper,
        "consignee": consignee,
        "notify": notify,
        "place_of_receipt": por,
        "place_of_delivery": pdl,
        "pol": ctxmap["pol"] or "—",
        "pod": ctxmap["pod"] or "—",
        "mode": fc.shipment_mode_label(fc.resolve_invoice_variant(enquiry)),
        "carrier": ctxmap["carrier"] or "—",
        "goods": goods,
        "legalese": BL_LEGALESE,
        "signatory_line": signatory,
    }

    from app.services.pdf_html_engine import html_to_pdf, render_bl_html

    core = html_to_pdf(render_bl_html(html_ctx))

    terms = _terms_page_pdf_bytes()
    if not terms:
        return core
    return merge_pdf_bytes(core, terms)


def pdf_bytes_to_docx_bytes(data: bytes) -> bytes:
    try:
        from pdf2docx import Converter  # noqa: PLC0415
    except ImportError as e:
        raise RuntimeError("DOC export requires pdf2docx") from e
    tmp = tempfile.mkdtemp(prefix="crm-doc-")
    try:
        pdf_path = os.path.join(tmp, "out.pdf")
        docx_path = os.path.join(tmp, "out.docx")
        with open(pdf_path, "wb") as f:
            f.write(data)
        cv = Converter(pdf_path)
        try:
            cv.convert(docx_path, start=0, end=None)
        finally:
            cv.close()
        with open(docx_path, "rb") as r:
            return r.read()
    finally:
        for name in ("out.pdf", "out.docx"):
            p = os.path.join(tmp, name)
            try:
                os.unlink(p)
            except OSError:
                pass
        try:
            os.rmdir(tmp)
        except OSError:
            pass
