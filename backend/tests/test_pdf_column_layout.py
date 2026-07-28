"""Layout checks on freight invoice / BL PDFs (PyMuPDF print layout)."""
from __future__ import annotations

import os

import fitz
import pytest

os.environ["PDF_ENGINE"] = "auto"

from app.config import Settings
from app.services import pdf_documents
from app.services.pdf_print_layout import build_invoice_pdf, build_transport_pdf

pytestmark = pytest.mark.nodb


def _minimal_invoice_ctx(**overrides):
    ctx = {
        "invoice_no": "INV-T",
        "variant_label": "Air",
        "header_text": "Test Co\nGSTIN: 27AAAAA0000A1Z5",
        "reverse_charge": "No",
        "e_invoice_ref": "—",
        "tax_mode": "cgst_sgst",
        "tax_regime_label": "CGST + SGST",
        "bill_to": "Bill\nLine\nGSTIN: 27BBBBB1111B1Z1",
        "shipper": "Ship",
        "consignee": "Cons",
        "invoice_date": "2026-01-01",
        "payment": "—",
        "shipment_mode": "Air",
        "mawb": "—",
        "hawb": "—",
        "igm": "—",
        "ex_rate": "1",
        "be_sb": "—",
        "weight": "—",
        "carrier": "—",
        "flight": "—",
        "pol": "—",
        "pod": "—",
        "etd": "—",
        "pkgs": "—",
        "line_rows": [
            {
                "no": "1",
                "name": "Freight",
                "sac": "9965",
                "qty": "1",
                "curr": "USD",
                "rate": "100",
                "taxable": "100",
                "tax_pct": "0",
                "cgst": "0",
                "sgst": "0",
                "igst": "0",
                "amount": "100",
            },
        ],
        "subtotal": "100",
        "half_tax": "0",
        "igst_tax": "0",
        "total": "100",
        "amount_words": "one hundred",
        "bank_details": "Bank",
        "signatory_line": "Test Co",
        "footer_note": "F",
        "logo_data_uri": None,
    }
    ctx.update(overrides)
    return ctx


def _minimal_bl_ctx():
    return {
        "copy_labels": ("ORIGINAL",),
        "logo_data_uri": None,
        "bl_no": "MTD-1",
        "shipper": "Shipper Co",
        "consignee": "Consignee Co",
        "notify": "Notify Co",
        "place_of_receipt": "BOM",
        "place_of_delivery": "FRA",
        "pol": "BOM",
        "pod": "FRA",
        "mode": "Air",
        "carrier": "LH",
        "goods": "Goods description",
        "legalese": pdf_documents.BL_LEGALESE,
        "signatory_line": "For Test Co",
        "issue_place": "Mumbai",
        "doc_title": "MULTIMODAL TRANSPORT DOCUMENT / BILL OF LADING",
        "doc_no_label": "MTD / BL NO",
        "conveyance_label": "VESSEL / VOYAGE",
        "pol_label": "PORT OF LOADING",
        "pod_label": "PORT OF DISCHARGE",
    }


def test_invoice_has_standard_sections_and_low_stroke_count():
    pdf = build_invoice_pdf(_minimal_invoice_ctx())
    doc = fitz.open(stream=pdf, filetype="pdf")
    try:
        text = doc[0].get_text()
        assert "TAX INVOICE" in text
        assert "Test Co" in text
        assert "BILL TO" in text
        assert "SHIPPER" in text
        assert "CONSIGNEE" in text
        assert "Authorised signatory" in text
        assert "Total" in text
        # Continuous frame + row guides; still far below old HTML box-soup (~300+)
        assert len(doc[0].get_drawings()) < 150
        dy = max(dr["rect"].y1 for dr in doc[0].get_drawings() if dr.get("rect"))
        assert dy >= 0.88 * 842.0, f"short invoice should fill page, drawBottom={dy}"
        tall = [
            dr
            for dr in doc[0].get_drawings()
            if dr.get("rect") and dr["rect"].width > 400 and dr["rect"].height > 200
        ]
        assert tall, "expected a tall continuous line-table frame"
    finally:
        doc.close()


def test_invoice_multipage_and_igst_header():
    rows = []
    for i in range(1, 40):
        rows.append(
            {
                "no": str(i),
                "name": f"Line {i} freight documentation handling charge",
                "sac": "9965",
                "qty": "1",
                "curr": "USD",
                "rate": "50",
                "taxable": "50",
                "tax_pct": "18",
                "cgst": "4.5",
                "sgst": "4.5",
                "igst": "9",
                "amount": "59",
            }
        )
    pdf = build_invoice_pdf(
        _minimal_invoice_ctx(
            tax_mode="igst",
            tax_regime_label="IGST",
            invoice_no="INV-MULTI",
            line_rows=rows,
        )
    )
    doc = fitz.open(stream=pdf, filetype="pdf")
    try:
        assert doc.page_count >= 2, f"expected multipage invoice, got {doc.page_count}"
        page0 = doc[0].get_text()
        assert "IGST" in page0
        assert "TAX INVOICE" in page0
        assert "Page 1 of" in page0
        dy0 = max(dr["rect"].y1 for dr in doc[0].get_drawings() if dr.get("rect"))
        assert dy0 >= 0.90 * 842.0, f"continuation page should fill, drawBottom={dy0}"
        assert "continued" in doc[1].get_text().lower()
        dy1 = max(dr["rect"].y1 for dr in doc[1].get_drawings() if dr.get("rect"))
        assert dy1 >= 0.88 * 842.0, f"last page should fill, drawBottom={dy1}"
    finally:
        doc.close()


def test_tax_mode_helpers():
    from app.services import pdf_freight_context as fc

    assert fc.resolve_tax_mode(seller_gstin="27AAAAA0000A1Z5", buyer_gstin="29BBBBB1111B1Z1") == "igst"
    assert fc.resolve_tax_mode(seller_gstin="27AAAAA0000A1Z5", buyer_gstin="27CCCCC2222C1Z5") == "cgst_sgst"
    letter, bank = fc.split_document_header("Co\nGSTIN: 27AAAAA0000A1Z5\nBANK:\nIFSC: X")
    assert "Co" in letter and "IFSC" in bank


def test_bl_has_mtd_form_structure():
    pdf = build_transport_pdf(_minimal_bl_ctx(), kind="bl")
    doc = fitz.open(stream=pdf, filetype="pdf")
    try:
        text = doc[0].get_text()
        assert "MTD / BL NO" in text
        assert "ORIGINAL" in text
        assert "SHIPPER:" in text
        assert "CONSIGNEE:" in text
        assert "NOTIFY PARTY:" in text
        assert "AUTHORISED SIGNATORY" in text
        assert len(doc[0].get_drawings()) < 80
    finally:
        doc.close()


def test_awb_title_swap():
    ctx = _minimal_bl_ctx()
    ctx["doc_title"] = "AIR WAYBILL (AWB)"
    ctx["doc_no_label"] = "AWB NO"
    ctx["bl_no"] = "176-123"
    pdf = build_transport_pdf(ctx, kind="awb")
    doc = fitz.open(stream=pdf, filetype="pdf")
    try:
        text = doc[0].get_text()
        assert "AIR WAYBILL" in text
        assert "AWB NO" in text
    finally:
        doc.close()


def test_settings_pdf_engine_normalized():
    assert Settings(pdf_engine="WeasyPrint").pdf_engine == "weasyprint"
    assert Settings(pdf_engine="story").pdf_engine == "story"
    with pytest.raises(ValueError, match="pdf_engine"):
        Settings(pdf_engine="invalid")


def test_default_builder_uses_print_layout(monkeypatch):
    monkeypatch.setenv("PDF_ENGINE", "auto")
    from app.config import get_settings

    get_settings.cache_clear()
    try:
        from app.services.pdf_documents import _render_invoice_bytes

        pdf = _render_invoice_bytes(_minimal_invoice_ctx())
        assert pdf.startswith(b"%PDF")
        doc = fitz.open(stream=pdf, filetype="pdf")
        try:
            assert "TAX INVOICE" in doc[0].get_text()
            assert len(doc[0].get_drawings()) < 120
        finally:
            doc.close()
    finally:
        get_settings.cache_clear()
