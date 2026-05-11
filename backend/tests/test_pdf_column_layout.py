"""Layout checks on freight invoice / BL PDFs (PyMuPDF table detection)."""
from __future__ import annotations

from pathlib import Path

import fitz
import pytest

from app.config import Settings
from app.services import pdf_documents
from app.services.pdf_html_engine import (
    _html_to_pdf_pymupdf,
    html_to_pdf,
    render_bl_html,
    render_invoice_html,
)

_STORY_BASE_URL = str(Path(__file__).resolve().parent.parent / "app" / "document_templates" / "html")


def _max_horizontal_rule_width_in_y_band(page: fitz.Page, y0: float, y1: float) -> float:
    best = 0.0
    for item in page.get_drawings():
        r = item.get("rect")
        if r is None or r.height > 2.5:
            continue
        if y0 <= float(r.y0) <= y1:
            best = max(best, float(r.width))
    return best


def _header_row_word_span(page: fitz.Page, anchor: str) -> float:
    """Horizontal span of words on the same row as ``anchor`` (Story vs WeasyPrint safe-ish check)."""
    words = page.get_text("words")
    y0 = next((w[1] for w in words if w[4] == anchor), None)
    if y0 is None:
        return 0.0
    band = [w for w in words if abs(w[1] - y0) < 10.0]
    if not band:
        return 0.0
    return float(max(w[2] for w in band) - min(w[0] for w in band))


def _minimal_invoice_ctx():
    return {
        "invoice_no": "INV-T",
        "variant_label": "Air",
        "reverse_charge": "No",
        "e_invoice_ref": "—",
        "bill_to": "Bill\nLine",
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
                "amount": "100",
            },
        ],
        "subtotal": "100",
        "half_tax": "0",
        "total": "100",
        "amount_words": "one",
        "bank_details": "Bank",
        "footer_note": "F",
        "logo_data_uri": None,
    }


def test_invoice_pdf_has_eleven_column_line_table():
    pdf = html_to_pdf(render_invoice_html(_minimal_invoice_ctx()))
    doc = fitz.open(stream=pdf, filetype="pdf")
    try:
        tables = doc[0].find_tables().tables
        wide = [t for t in tables if getattr(t, "col_count", 0) >= 11]
        assert wide, f"expected an 11-col line-items table, got {[t.col_count for t in tables]}"
        t = max(wide, key=lambda x: x.bbox[2] - x.bbox[0])
        assert t.col_count == 11
        assert (t.bbox[2] - t.bbox[0]) > 200
        last = t.extract()[-1]
        assert len(last) == 11, last
        lab = str(last[5] or "").strip()
        assert lab == "Total", f"totals label cell should be Total, got {last!r}"
    finally:
        doc.close()


def test_bl_pdf_has_three_column_routing_tables():
    bl = {
        "copy_labels": ("ORIGINAL",),
        "logo_data_uri": None,
        "bl_no": "BL-1",
        "shipper": "s",
        "consignee": "c",
        "notify": "n",
        "place_of_receipt": "r",
        "place_of_delivery": "d2",
        "pol": "p",
        "pod": "d",
        "mode": "m",
        "carrier": "v",
        "goods": "g",
        "legalese": pdf_documents.BL_LEGALESE,
        "signatory_line": "sig",
    }
    pdf = html_to_pdf(render_bl_html(bl))
    doc = fitz.open(stream=pdf, filetype="pdf")
    try:
        tables = doc[0].find_tables().tables
        triples = [t for t in tables if getattr(t, "col_count", 0) == 3]
        assert len(triples) >= 2, f"expected >=2 three-column BL grids, got {[t.col_count for t in tables]}"
    finally:
        doc.close()


def test_invoice_pymupdf_story_line_grid_not_collapsed():
    """PyMuPDF Story does not honor full pt width like WeasyPrint; keep a floor on 11-col + header span."""
    pdf = _html_to_pdf_pymupdf(render_invoice_html(_minimal_invoice_ctx()), base_url=_STORY_BASE_URL)
    doc = fitz.open(stream=pdf, filetype="pdf")
    try:
        page = doc[0]
        elevens = [t for t in page.find_tables().tables if getattr(t, "col_count", 0) == 11]
        assert elevens, "expected an 11-col line-items table in Story output"
        tw = max(t.bbox[2] - t.bbox[0] for t in elevens)
        span = _header_row_word_span(page, "S.No")
        assert tw >= 300.0, f"find_tables line grid width {tw}"
        assert span >= 350.0, f"header word span {span}"
    finally:
        doc.close()


def test_bl_pymupdf_story_routing_tables_detectable():
    bl = {
        "copy_labels": ("ORIGINAL",),
        "logo_data_uri": None,
        "bl_no": "BL-1",
        "shipper": "s",
        "consignee": "c",
        "notify": "n",
        "place_of_receipt": "r",
        "place_of_delivery": "d2",
        "pol": "p",
        "pod": "d",
        "mode": "m",
        "carrier": "v",
        "goods": "g",
        "legalese": pdf_documents.BL_LEGALESE,
        "signatory_line": "sig",
    }
    pdf = _html_to_pdf_pymupdf(render_bl_html(bl), base_url=_STORY_BASE_URL)
    doc = fitz.open(stream=pdf, filetype="pdf")
    try:
        page = doc[0]
        triples = [t for t in page.find_tables().tables if getattr(t, "col_count", 0) == 3]
        assert len(triples) >= 2, f"expected >=2 three-column BL grids, got {[t.col_count for t in page.find_tables().tables]}"
        min_w = min(t.bbox[2] - t.bbox[0] for t in triples)
        assert min_w >= 150.0, f"narrowest routing table bbox {min_w}"
        span = _header_row_word_span(page, "RECEIPT")
        assert span >= 200.0, f"routing header word span {span}"
    finally:
        doc.close()


def test_settings_pdf_engine_normalized():
    assert Settings(pdf_engine="WeasyPrint").pdf_engine == "weasyprint"
    assert Settings(pdf_engine="story").pdf_engine == "story"
    with pytest.raises(ValueError, match="pdf_engine"):
        Settings(pdf_engine="invalid")


def test_html_to_pdf_uses_weasyprint_http_service_when_configured(monkeypatch):
    import httpx

    monkeypatch.setenv("WEASYPRINT_SERVICE_URL", "http://weasyprint:8080")
    monkeypatch.setenv("PDF_ENGINE", "weasyprint")

    from app.config import get_settings

    get_settings.cache_clear()

    calls: list[tuple[str, dict]] = []

    def fake_post(url: str, **kwargs):
        calls.append((url, kwargs))

        class R:
            content = b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF"

            def raise_for_status(self) -> None:
                pass

        return R()

    monkeypatch.setattr(httpx, "post", fake_post)

    from app.services.pdf_html_engine import html_to_pdf

    try:
        out = html_to_pdf("<!DOCTYPE html><html><body>a</body></html>", base_url="/tmp")
        assert out.startswith(b"%PDF")
        assert calls and calls[0][0] == "http://weasyprint:8080/render"
        body = calls[0][1].get("json") or {}
        assert "html" in body and "base_url" in body
    finally:
        get_settings.cache_clear()


def test_story_invoice_gst_horizontal_rules_narrower_than_line_grid():
    """PyMuPDF Story: GST band border strokes are visibly narrower than the line-items grid (vector check)."""
    pdf = _html_to_pdf_pymupdf(render_invoice_html(_minimal_invoice_ctx()), base_url=_STORY_BASE_URL)
    doc = fitz.open(stream=pdf, filetype="pdf")
    try:
        page = doc[0]
        gst_w = _max_horizontal_rule_width_in_y_band(page, 60.0, 150.0)
        line_w = _max_horizontal_rule_width_in_y_band(page, 360.0, 520.0)
        assert gst_w > 200.0, f"no GST-width strokes in band: {gst_w}"
        assert line_w > 350.0, f"no line-grid strokes in band: {line_w}"
        assert gst_w < line_w * 0.85, f"expected Story GST ({gst_w}) narrower than line grid ({line_w})"
    finally:
        doc.close()
