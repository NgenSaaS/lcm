"""Freight tax invoice + BL: HTML tables + attributes, plus a small print CSS block, then PDF (A4).

``table.doc`` / ``table.doc-banner`` get explicit CSS borders and DejaVu body font so WeasyPrint
and PyMuPDF Story both match the intended layout; HTML ``border=`` is kept for older parsers."""
from __future__ import annotations

import html
import logging
import re
from io import BytesIO
from typing import Any

logger = logging.getLogger(__name__)

_STORY_FALLBACK_WARNED = False


def _mm_to_pt(mm: float) -> float:
    """CSS/print length: millimetres → points (72 pt per inch)."""
    return mm * 72.0 / 25.4


def _a4_content_width_pt(left_margin_mm: float, right_margin_mm: float) -> float:
    """Printable width inside A4 (210 mm) after left/right @page margins."""
    return _mm_to_pt(210.0) - _mm_to_pt(left_margin_mm) - _mm_to_pt(right_margin_mm)


def _pdf_plain(s: Any) -> str:
    """Normalize unicode dashes / nbsp for PDF engines that subset fonts badly."""
    t = "" if s is None else str(s)
    for ch in ("\u2014", "\u2013", "\u2212"):
        t = t.replace(ch, "-")
    t = t.replace("\u00a0", " ")
    return t


def _e(s: Any) -> str:
    """Escape for HTML text nodes."""
    return html.escape(_pdf_plain(s), quote=False)


def _eq(s: Any) -> str:
    """Escape for double-quoted attributes (e.g. img src)."""
    return html.escape(_pdf_plain(s), quote=True)


def _br(s: Any) -> str:
    """Escape multiline text and turn newlines into ``<br/>`` (no CSS ``pre-line``)."""
    return html.escape(_pdf_plain(s), quote=False).replace("\n", "<br/>")


# A4 content width (pt) matching @page left/right margins — fixes shrink-wrapped tables in Story/WeasyPrint.
_INV_PAGE_TOP_MM = 10.0
_INV_PAGE_LR_MM = 12.0
_INV_PAGE_BOTTOM_MM = 12.0
_BL_PAGE_MARGIN_MM = 11.0

_INV_ROOT_PT = round(_a4_content_width_pt(_INV_PAGE_LR_MM, _INV_PAGE_LR_MM), 2)
_BL_ROOT_PT = round(_a4_content_width_pt(_BL_PAGE_MARGIN_MM, _BL_PAGE_MARGIN_MM), 2)


def _colgroup_triple_pt(root_pt: float) -> str:
    """Three equal-ish columns in points (sums to root_pt) for PyMuPDF Story."""
    a = round(0.34 * root_pt, 2)
    b = round(0.33 * root_pt, 2)
    c = round(root_pt - a - b, 2)
    return (
        f'<colgroup><col style="width:{a}pt"/><col style="width:{b}pt"/><col style="width:{c}pt"/></colgroup>'
    )


def _colgroup_ship_pt(root_pt: float) -> str:
    """Shipment 4-column grid in points."""
    a = round(0.18 * root_pt, 2)
    b = round(0.32 * root_pt, 2)
    c = round(0.18 * root_pt, 2)
    d = round(root_pt - a - b - c, 2)
    return (
        f'<colgroup><col style="width:{a}pt"/><col style="width:{b}pt"/>'
        f'<col style="width:{c}pt"/><col style="width:{d}pt"/></colgroup>'
    )


def _colgroup_line_items_pt(root_pt: float) -> str:
    """11-column line grid in points (matches previous % split)."""
    ratios = (0.04, 0.22, 0.08, 0.06, 0.05, 0.08, 0.10, 0.05, 0.08, 0.08, 0.16)
    parts: list[str] = []
    acc = 0.0
    for i, r in enumerate(ratios):
        if i < len(ratios) - 1:
            wcol = round(r * root_pt, 2)
            acc += wcol
        else:
            wcol = round(root_pt - acc, 2)
        parts.append(f'<col style="width:{wcol}pt"/>')
    return "<colgroup>" + "".join(parts) + "</colgroup>"


def _page_frame_open(root_pt: float, *, page_break_before: bool = False) -> str:
    """Single full-width frame so PyMuPDF Story sizes nested tables to the printable width."""
    rp = round(root_pt, 2)
    extra = " page-break-before: always;" if page_break_before else ""
    return (
        f'<div class="page-frame" style="width:{rp}pt;min-width:{rp}pt;max-width:{rp}pt;'
        f"box-sizing:border-box;margin:0;padding:0;{extra}\">"
    )


_PAGE_FRAME_CLOSE = "</div>"


def _table_width_px(root_pt: float) -> int:
    """HTML4 table width attribute is CSS pixels; convert pt so MuPDF/Story matches printable width."""
    return max(1, int(round(float(root_pt) * 96.0 / 72.0)))


def _print_css_shared() -> str:
    """Borders + fixed table layout (body font/width set per document)."""
    return """
table { border-collapse: collapse; border-spacing: 0; }
table.plain, table.plain td { border: none !important; }
table.plain.doc-fixed {
  width: 100% !important;
  max-width: 100% !important;
  box-sizing: border-box;
}
table.doc {
  width: 100% !important;
  max-width: 100% !important;
  box-sizing: border-box;
  border: 1px solid #333333 !important;
}
table.doc-banner {
  width: 100% !important;
  max-width: 100% !important;
  box-sizing: border-box;
  border: 2px solid #111111 !important;
  table-layout: fixed !important;
}
table.doc-fixed, table.doc.doc-fixed { table-layout: fixed !important; width: 100% !important; }
table.doc > tbody > tr > td, table.doc > tbody > tr > th,
table.doc > thead > tr > td, table.doc > thead > tr > th,
table.doc > tr > td, table.doc > tr > th {
  border: 1px solid #333333 !important;
  padding: 4px 5px;
  vertical-align: top;
  overflow-wrap: break-word;
  word-wrap: break-word;
}
table.doc thead th { background-color: #E0E0E0; font-weight: bold; }
table.doc tr > th { background-color: #E0E0E0; font-weight: bold; }
table.doc-banner td { border: none !important; padding: 6px !important; }
table.plain.doc-fixed img.doc-logo { vertical-align: top; }
"""


def _invoice_logo_img(src_escaped: str) -> str:
    """Logo sizing for print: HTML width= is unreliable in WeasyPrint (SVG / large rasters)."""
    mw = round(0.22 * _INV_ROOT_PT, 1)
    mh = 52.0
    return (
        f'<img class="doc-logo" src="{src_escaped}" alt="Logo" '
        f'style="display:block;max-width:{mw}pt;max-height:{mh}pt;'
        f"width:auto;height:auto;object-fit:contain;box-sizing:border-box\"/>"
    )


def _bl_logo_img(src_escaped: str) -> str:
    mw = round(0.20 * _BL_ROOT_PT, 1)
    mh = 48.0
    return (
        f'<img class="doc-logo" src="{src_escaped}" alt="" '
        f'style="display:block;max-width:{mw}pt;max-height:{mh}pt;'
        f"width:auto;height:auto;object-fit:contain;box-sizing:border-box\"/>"
    )


def _invoice_minimal_css(*, invoice_no: str = "") -> str:
    w = _INV_ROOT_PT
    inv_esc = html.escape(_pdf_plain(invoice_no), quote=True)
    return f"""<style type="text/css">
@page {{
  size: A4;
  margin: {_INV_PAGE_TOP_MM}mm {_INV_PAGE_LR_MM}mm {_INV_PAGE_BOTTOM_MM}mm {_INV_PAGE_LR_MM}mm;
  @top-left {{
    content: "Tax Invoice {inv_esc}";
    font-size: 8pt;
    font-family: "DejaVu Sans", DejaVu Sans, Arial, Helvetica, sans-serif;
    color: #444444;
  }}
  @bottom-center {{
    content: "Page " counter(page) " of " counter(pages);
    font-size: 8pt;
    font-family: "DejaVu Sans", DejaVu Sans, Arial, Helvetica, sans-serif;
    color: #444444;
  }}
}}
body.inv-root {{
  width: {w}pt;
  min-width: {w}pt;
  max-width: {w}pt;
  margin: 0;
  padding: 0;
  box-sizing: border-box;
  font-family: "DejaVu Sans", DejaVu Sans, Arial, Helvetica, sans-serif;
  font-size: 9pt;
  color: #111111;
  font-variant-ligatures: none;
  font-feature-settings: "liga" 0, "clig" 0, "dlig" 0;
}}
div.page-frame {{ display: block; }}
.page-frame table.doc {{ width: 100% !important; max-width: 100% !important; }}
.page-frame table.plain.doc-fixed {{ width: 100% !important; max-width: 100% !important; }}
table.doc-title, table.doc-title > tbody > tr > td, table.doc-title > tr > td {{
  width: 100% !important;
  text-align: center !important;
}}
table.doc thead {{ display: table-header-group; }}
table.doc tbody {{ display: table-row-group; }}
div.inv-totals-block {{
  page-break-inside: avoid;
  break-inside: avoid;
}}
{_print_css_shared()}
</style>"""


def _bl_minimal_css() -> str:
    w = _BL_ROOT_PT
    m = _BL_PAGE_MARGIN_MM
    return f"""<style type="text/css">
@page {{
  size: A4;
  margin: {m}mm;
  @bottom-center {{
    content: "Page " counter(page) " of " counter(pages);
    font-size: 8pt;
    font-family: "DejaVu Sans", DejaVu Sans, Arial, Helvetica, sans-serif;
    color: #444444;
  }}
}}
body.bl-root {{
  width: {w}pt;
  min-width: {w}pt;
  max-width: {w}pt;
  margin: 0;
  padding: 0;
  box-sizing: border-box;
  font-family: "DejaVu Sans", DejaVu Sans, Arial, Helvetica, sans-serif;
  font-size: 9pt;
  color: #111111;
  font-variant-ligatures: none;
  font-feature-settings: "liga" 0, "clig" 0, "dlig" 0;
}}
div.page-frame {{ display: block; }}
.page-frame table.doc {{ width: 100% !important; max-width: 100% !important; }}
.page-frame table.plain.doc-fixed {{ width: 100% !important; max-width: 100% !important; }}
table.doc-title, table.doc-title > tbody > tr > td, table.doc-title > tr > td {{
  width: 100% !important;
  text-align: center !important;
}}
div.bl-sign-block {{
  page-break-inside: avoid;
  break-inside: avoid;
  margin-top: 8pt;
}}
{_print_css_shared()}
</style>"""


def render_invoice_html(ctx: dict[str, Any]) -> str:
    inv_no = _e(ctx.get("invoice_no"))
    variant = _e(ctx.get("variant_label"))
    tax_mode = (ctx.get("tax_mode") or "cgst_sgst").strip().lower()
    if tax_mode not in ("cgst_sgst", "igst"):
        tax_mode = "cgst_sgst"
    tax_h1 = "IGST" if tax_mode == "igst" else "CGST"
    tax_h2 = "—" if tax_mode == "igst" else "SGST"

    if ctx.get("logo_data_uri"):
        logo = str(ctx["logo_data_uri"])
        logo_row_inner = _invoice_logo_img(_eq(logo))
    else:
        logo_row_inner = "&nbsp;"

    header_text = (ctx.get("header_text") or "").strip()
    header_html = _br(header_text) if header_text else "&nbsp;"

    logo_w = round(0.28 * _INV_ROOT_PT, 2)
    hdr_w = round(_INV_ROOT_PT - logo_w, 2)

    rows_html_parts: list[str] = []
    line_rows: list[dict[str, str]] = ctx.get("line_rows") or []
    if not line_rows:
        rows_html_parts.append(
            '<tr bgcolor="#FFFFFF"><td colspan="11" align="center" valign="top">-</td></tr>'
        )
    for r in line_rows:
        if tax_mode == "igst":
            t1 = _e(r.get("igst") or r.get("cgst") or "—")
            t2 = "—"
        else:
            t1 = _e(r.get("cgst"))
            t2 = _e(r.get("sgst"))
        rows_html_parts.append(
            "<tr>"
            f'<td align="center" valign="top">{_e(r.get("no"))}</td>'
            f'<td align="left" valign="top">{_e(r.get("name"))}</td>'
            f'<td align="center" valign="top">{_e(r.get("sac"))}</td>'
            f'<td align="right" valign="top">{_e(r.get("qty"))}</td>'
            f'<td align="center" valign="top">{_e(r.get("curr"))}</td>'
            f'<td align="right" valign="top">{_e(r.get("rate"))}</td>'
            f'<td align="right" valign="top">{_e(r.get("taxable"))}</td>'
            f'<td align="right" valign="top">{_e(r.get("tax_pct"))}</td>'
            f'<td align="right" valign="top">{t1}</td>'
            f'<td align="right" valign="top">{t2}</td>'
            f'<td align="right" valign="top">{_e(r.get("amount"))}</td>'
            "</tr>"
        )
    rows_html = "\n".join(rows_html_parts)
    tw_px = _table_width_px(_INV_ROOT_PT)

    if tax_mode == "igst":
        tot_t1 = _e(ctx.get("igst_tax") or ctx.get("half_tax"))
        tot_t2 = "—"
    else:
        tot_t1 = _e(ctx.get("half_tax"))
        tot_t2 = _e(ctx.get("half_tax"))

    signatory = _e(ctx.get("signatory_line") or "Authorised signatory")
    tax_regime = _e(ctx.get("tax_regime_label") or ("IGST" if tax_mode == "igst" else "CGST + SGST"))

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>Tax Invoice {inv_no}</title>
{_invoice_minimal_css(invoice_no=str(ctx.get("invoice_no") or ""))}
</head>
<body class="inv-root" bgcolor="#FFFFFF">

{_page_frame_open(_INV_ROOT_PT)}
<table width="{tw_px}" border="0" cellspacing="0" cellpadding="4" class="plain doc-fixed" style="width:100%; box-sizing:border-box;">
<colgroup><col style="width:{logo_w}pt"/><col style="width:{hdr_w}pt"/></colgroup>
<tr valign="top">
<td align="left" valign="top">{logo_row_inner}</td>
<td align="left" valign="top"><font size="2">{header_html}</font></td>
</tr>
</table>

<br/>
<table width="{tw_px}" border="0" cellspacing="0" cellpadding="2" class="plain doc-fixed doc-title" style="width:100%; box-sizing:border-box;">
<tr><td align="center" valign="middle"><font size="4"><b>TAX INVOICE</b></font></td></tr>
<tr><td align="center" valign="middle"><font size="2">({variant})</font></td></tr>
</table>
<table width="{tw_px}" border="0" cellspacing="0" cellpadding="0"><tr><td><hr noshade size="1"/></td></tr></table>
<br/>

<table width="{tw_px}" border="1" cellspacing="0" cellpadding="4" class="doc doc-fixed" style="width:100%; box-sizing:border-box;">
{_colgroup_triple_pt(_INV_ROOT_PT)}
<tr valign="top">
<td align="left" valign="top"><font size="1"><b>GST / TAX</b></font><br/><font size="2">{tax_regime}</font></td>
<td align="center" valign="top"><font size="1"><b>REVERSE CHARGE</b></font><br/><font size="2">{_e(ctx.get("reverse_charge"))}</font></td>
<td align="right" valign="top"><font size="1"><b>E-INVOICE REF</b></font><br/><font size="2">{_e(ctx.get("e_invoice_ref"))}</font></td>
</tr>
</table>
<br/>

<table width="{tw_px}" border="1" cellspacing="0" cellpadding="5" class="doc doc-fixed" style="width:100%; box-sizing:border-box;">
{_colgroup_triple_pt(_INV_ROOT_PT)}
<tr valign="top">
<td align="left" valign="top"><font size="1"><b>BILL TO</b></font><br/><font size="2">{_br(ctx.get("bill_to"))}</font></td>
<td align="left" valign="top"><font size="1"><b>SHIPPER</b></font><br/><font size="2">{_br(ctx.get("shipper"))}</font></td>
<td align="left" valign="top"><font size="1"><b>CONSIGNEE</b></font><br/><font size="2">{_br(ctx.get("consignee"))}</font></td>
</tr>
</table>
<br/>

<table width="{tw_px}" border="1" cellspacing="0" cellpadding="4" class="doc doc-fixed" style="width:100%; box-sizing:border-box;">
{_colgroup_ship_pt(_INV_ROOT_PT)}
<tr>
<td bgcolor="#F0F0F0" align="left" valign="middle"><b>Invoice no.</b></td>
<td align="left" valign="middle">{_e(ctx.get("invoice_no"))}</td>
<td bgcolor="#F0F0F0" align="left" valign="middle"><b>Invoice date</b></td>
<td align="left" valign="middle">{_e(ctx.get("invoice_date"))}</td>
</tr>
<tr>
<td bgcolor="#F0F0F0" align="left" valign="middle"><b>Payment</b></td>
<td align="left" valign="middle">{_e(ctx.get("payment"))}</td>
<td bgcolor="#F0F0F0" align="left" valign="middle"><b>Shipment mode</b></td>
<td align="left" valign="middle">{_e(ctx.get("shipment_mode"))}</td>
</tr>
<tr>
<td bgcolor="#F0F0F0" align="left" valign="middle"><b>MAWB / ref.</b></td>
<td align="left" valign="middle">{_e(ctx.get("mawb"))}</td>
<td bgcolor="#F0F0F0" align="left" valign="middle"><b>HAWB</b></td>
<td align="left" valign="middle">{_e(ctx.get("hawb"))}</td>
</tr>
<tr>
<td bgcolor="#F0F0F0" align="left" valign="middle"><b>IGM</b></td>
<td align="left" valign="middle">{_e(ctx.get("igm"))}</td>
<td bgcolor="#F0F0F0" align="left" valign="middle"><b>Ex. rate</b></td>
<td align="left" valign="middle">{_e(ctx.get("ex_rate"))}</td>
</tr>
<tr>
<td bgcolor="#F0F0F0" align="left" valign="middle"><b>BE / SB</b></td>
<td align="left" valign="middle">{_e(ctx.get("be_sb"))}</td>
<td bgcolor="#F0F0F0" align="left" valign="middle"><b>Gross weight</b></td>
<td align="left" valign="middle">{_e(ctx.get("weight"))}</td>
</tr>
<tr>
<td bgcolor="#F0F0F0" align="left" valign="middle"><b>Carrier / line</b></td>
<td align="left" valign="middle">{_e(ctx.get("carrier"))}</td>
<td bgcolor="#F0F0F0" align="left" valign="middle"><b>Flight / voyage</b></td>
<td align="left" valign="middle">{_e(ctx.get("flight"))}</td>
</tr>
<tr>
<td bgcolor="#F0F0F0" align="left" valign="middle"><b>Origin</b></td>
<td align="left" valign="middle">{_e(ctx.get("pol"))}</td>
<td bgcolor="#F0F0F0" align="left" valign="middle"><b>Destination</b></td>
<td align="left" valign="middle">{_e(ctx.get("pod"))}</td>
</tr>
<tr>
<td bgcolor="#F0F0F0" align="left" valign="middle"><b>ETD</b></td>
<td align="left" valign="middle">{_e(ctx.get("etd"))}</td>
<td bgcolor="#F0F0F0" align="left" valign="middle"><b>Packages</b></td>
<td align="left" valign="middle">{_e(ctx.get("pkgs"))}</td>
</tr>
</table>
<br/>

<table width="{tw_px}" border="1" cellspacing="0" cellpadding="3" class="doc doc-fixed" style="width:100%; box-sizing:border-box;">
{_colgroup_line_items_pt(_INV_ROOT_PT)}
<thead>
<tr bgcolor="#E0E0E0">
<th align="center" valign="middle"><font size="2">S.No</font></th>
<th align="center" valign="middle"><font size="2">Description</font></th>
<th align="center" valign="middle"><font size="2">SAC</font></th>
<th align="center" valign="middle"><font size="2">Qty</font></th>
<th align="center" valign="middle"><font size="2">Curr</font></th>
<th align="center" valign="middle"><font size="2">Rate</font></th>
<th align="center" valign="middle"><font size="2">Taxable</font></th>
<th align="center" valign="middle"><font size="2">Tax%</font></th>
<th align="center" valign="middle"><font size="2">{tax_h1}</font></th>
<th align="center" valign="middle"><font size="2">{tax_h2}</font></th>
<th align="center" valign="middle"><font size="2">Amount</font></th>
</tr>
</thead>
<tbody>
{rows_html}
</tbody>
</table>
<br/>

<div class="inv-totals-block">
<table width="{tw_px}" border="1" cellspacing="0" cellpadding="3" class="doc doc-fixed" style="width:100%; box-sizing:border-box;">
{_colgroup_line_items_pt(_INV_ROOT_PT)}
<tr bgcolor="#F5F5F5">
<td align="center" valign="middle" colspan="5">&nbsp;</td>
<td align="right" valign="middle"><b>Total</b></td>
<td align="right" valign="middle"><b>{_e(ctx.get("subtotal"))}</b></td>
<td align="right" valign="middle">&nbsp;</td>
<td align="right" valign="middle"><b>{tot_t1}</b></td>
<td align="right" valign="middle"><b>{tot_t2}</b></td>
<td align="right" valign="middle"><b>{_e(ctx.get("total"))}</b></td>
</tr>
</table>
<br/>
<table width="{tw_px}" border="1" cellspacing="0" cellpadding="5" class="doc doc-fixed" style="width:100%; box-sizing:border-box;">
<colgroup><col style="width:{_INV_ROOT_PT}pt"/></colgroup>
<tr><td align="left" valign="top"><font size="2"><b>Amount in words:</b> {_e(ctx.get("amount_words"))}</font></td></tr>
</table>
<br/>
<table width="{tw_px}" border="1" cellspacing="0" cellpadding="6" bgcolor="#FAFAFA" class="doc doc-fixed" style="width:100%; box-sizing:border-box;">
<colgroup><col style="width:{_INV_ROOT_PT}pt"/></colgroup>
<tr><td align="left" valign="top"><font size="2"><b>BANK DETAILS</b><br/><br/>{_br(ctx.get("bank_details"))}</font></td></tr>
</table>
<br/>
<table width="{tw_px}" border="1" cellspacing="0" cellpadding="8" class="doc doc-fixed" style="width:100%; box-sizing:border-box;">
{_colgroup_triple_pt(_INV_ROOT_PT)}
<tr valign="bottom">
<td align="left" valign="top" colspan="2"><font size="1" color="#444444">{_e(ctx.get("footer_note"))}</font></td>
<td align="center" valign="bottom"><font size="2"><b>For {signatory}</b></font><br/><br/><br/><font size="1">Authorised signatory</font></td>
</tr>
</table>
</div>

{_PAGE_FRAME_CLOSE}
</body>
</html>"""


def _bl_sheet_html(ctx: dict[str, Any], copy_label: str, *, page_break_before: bool) -> str:
    """One BL copy using nested tables and HTML attributes (page-break only on second+ copy)."""
    bw = _BL_ROOT_PT

    if ctx.get("logo_data_uri"):
        logo = str(ctx["logo_data_uri"])
        logo_row_inner = _bl_logo_img(_eq(logo))
    else:
        logo_row_inner = "&nbsp;"

    tw_px = _table_width_px(bw)
    open_tbl = (
        f'<table width="{tw_px}" border="0" cellspacing="0" cellpadding="0" '
        f'class="plain doc-fixed" style="width:100%; box-sizing:border-box;">'
    )

    return f"""{_page_frame_open(bw, page_break_before=page_break_before)}
{open_tbl}
<tr><td align="center" valign="middle">
<table width="{tw_px}" border="2" cellspacing="0" cellpadding="4" class="doc-banner" style="width:100%; box-sizing:border-box;"><tr><td align="center" valign="middle"><font size="2"><b>{_e(copy_label)}</b></font></td></tr></table>
</td></tr>
<tr valign="top">
<td align="left" valign="top">{logo_row_inner}</td>
</tr>
</table>
<br/>
<table width="{tw_px}" border="0" cellspacing="0" cellpadding="2" class="plain doc-fixed doc-title" style="width:100%; box-sizing:border-box;">
<tr><td align="center" valign="middle"><font size="3"><b>{_e(ctx.get("doc_title") or "MULTIMODAL TRANSPORT DOCUMENT")}</b></font></td></tr>
</table>
<table width="{tw_px}" border="0" cellspacing="0" cellpadding="2"><tr><td align="left" valign="middle"><font size="2"><b>{_e(ctx.get("doc_no_label") or "MTD / BL NO")}:</b> {_e(ctx.get("bl_no"))}</font></td></tr></table>
<br/>
<table width="{tw_px}" border="0" cellspacing="0" cellpadding="2"><tr><td align="justify" valign="top"><font size="1">{_br(ctx.get("legalese"))}</font></td></tr></table>
<br/>

<table width="{tw_px}" border="1" cellspacing="0" cellpadding="5" class="doc doc-fixed" style="width:100%; box-sizing:border-box;">
<colgroup><col style="width:{_BL_ROOT_PT}pt"/></colgroup>
<tr><td align="left" valign="top"><font size="1"><b>SHIPPER</b></font><br/><font size="2">{_br(ctx.get("shipper"))}</font></td></tr>
</table>
<br/>
<table width="{tw_px}" border="1" cellspacing="0" cellpadding="5" class="doc doc-fixed" style="width:100%; box-sizing:border-box;">
<colgroup><col style="width:{_BL_ROOT_PT}pt"/></colgroup>
<tr><td align="left" valign="top"><font size="1"><b>CONSIGNEE</b></font><br/><font size="2">{_br(ctx.get("consignee"))}</font></td></tr>
</table>
<br/>
<table width="{tw_px}" border="1" cellspacing="0" cellpadding="5" class="doc doc-fixed" style="width:100%; box-sizing:border-box;">
<colgroup><col style="width:{_BL_ROOT_PT}pt"/></colgroup>
<tr><td align="left" valign="top"><font size="1"><b>NOTIFY PARTY</b></font><br/><font size="2">{_br(ctx.get("notify"))}</font></td></tr>
</table>
<br/>

<table width="{tw_px}" border="1" cellspacing="0" cellpadding="4" class="doc doc-fixed" style="width:100%; box-sizing:border-box;">
{_colgroup_triple_pt(_BL_ROOT_PT)}
<tr valign="top">
<td align="left" valign="top"><font size="1"><b>PLACE OF RECEIPT</b></font><br/><font size="2">{_e(ctx.get("place_of_receipt") or ctx.get("pol"))}</font></td>
<td align="left" valign="top"><font size="1"><b>{_e(ctx.get("pol_label") or "PORT OF LOADING")}</b></font><br/><font size="2">{_e(ctx.get("pol"))}</font></td>
<td align="left" valign="top"><font size="1"><b>MODE / MEANS</b></font><br/><font size="2">{_e(ctx.get("mode"))}</font></td>
</tr>
</table>
<br/>
<table width="{tw_px}" border="1" cellspacing="0" cellpadding="4" class="doc doc-fixed" style="width:100%; box-sizing:border-box;">
{_colgroup_triple_pt(_BL_ROOT_PT)}
<tr valign="top">
<td align="left" valign="top"><font size="1"><b>{_e(ctx.get("conveyance_label") or "VESSEL / VOYAGE")}</b></font><br/><font size="2">{_e(ctx.get("carrier"))}</font></td>
<td align="left" valign="top"><font size="1"><b>{_e(ctx.get("pod_label") or "PORT OF DISCHARGE")}</b></font><br/><font size="2">{_e(ctx.get("pod"))}</font></td>
<td align="left" valign="top"><font size="1"><b>PLACE OF DELIVERY</b></font><br/><font size="2">{_e(ctx.get("place_of_delivery") or ctx.get("pod"))}</font></td>
</tr>
</table>
<br/>

<table width="{tw_px}" border="1" cellspacing="0" cellpadding="6" class="doc doc-fixed" style="width:100%; box-sizing:border-box;">
<colgroup><col style="width:{_BL_ROOT_PT}pt"/></colgroup>
<tr><td align="left" valign="top" height="160"><font size="1"><b>MARKS &amp; DESCRIPTION OF PACKAGES AND GOODS</b></font><br/><br/><font size="2">{_br(ctx.get("goods"))}</font></td></tr>
</table>
<br/>
<div class="bl-sign-block">
<table width="{tw_px}" border="1" cellspacing="0" cellpadding="8" class="doc doc-fixed" style="width:100%; box-sizing:border-box;">
{_colgroup_triple_pt(_BL_ROOT_PT)}
<tr valign="bottom">
<td align="left" valign="top" colspan="2"><font size="1">Place and date of issue: {_e(ctx.get("issue_place") or "—")}</font></td>
<td align="center" valign="bottom" height="72"><font size="2"><b>{_e(ctx.get("signatory_line") or "Carrier / Agent")}</b></font><br/><br/><font size="1">Signature / stamp</font></td>
</tr>
</table>
</div>
{_PAGE_FRAME_CLOSE}
"""


def render_bl_html(ctx: dict[str, Any]) -> str:
    labels = list(ctx.get("copy_labels") or ("ORIGINAL", "COPY NON-NEGOTIABLE"))
    parts = [_bl_sheet_html(ctx, labels[0], page_break_before=False)]
    for lab in labels[1:]:
        parts.append(_bl_sheet_html(ctx, lab, page_break_before=True))
    body = "\n".join(parts)
    bl_no = _e(ctx.get("bl_no"))
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>MTD {bl_no}</title>
{_bl_minimal_css()}
</head>
<body class="bl-root" bgcolor="#FFFFFF">
{body}
</body>
</html>"""


def _story_content_rect(mediabox: Any, html_string: str) -> Any:
    """Printable inset matching @page margins in CSS (invoice vs BL body class)."""
    import fitz

    if 'class="inv-root"' in html_string:
        l_pt = r_pt = _mm_to_pt(_INV_PAGE_LR_MM)
        t_pt = _mm_to_pt(_INV_PAGE_TOP_MM)
        b_pt = _mm_to_pt(_INV_PAGE_BOTTOM_MM)
    elif 'class="bl-root"' in html_string:
        m_pt = _mm_to_pt(_BL_PAGE_MARGIN_MM)
        l_pt = r_pt = t_pt = b_pt = m_pt
    else:
        # Unknown template: legacy Story inset
        l_pt = r_pt = t_pt = b_pt = 24.0
    return fitz.Rect(
        mediabox.x0 + l_pt,
        mediabox.y0 + t_pt,
        mediabox.x1 - r_pt,
        mediabox.y1 - b_pt,
    )


_WEASY_PAGE_MARGIN_BOX_RE = re.compile(
    r"@(?:top|bottom|left|right)-(?:left|center|right|middle)\s*\{[^{}]*\}",
    re.IGNORECASE | re.DOTALL,
)


def _story_safe_html(html_string: str) -> str:
    """Strip WeasyPrint-only @page margin boxes — Story's CSS parser rejects them."""
    return _WEASY_PAGE_MARGIN_BOX_RE.sub("", html_string)


def _html_to_pdf_pymupdf(html_string: str, *, base_url: str) -> bytes:
    """HTML → PDF via PyMuPDF Story (fallback when WeasyPrint is unavailable)."""
    try:
        import fitz
    except ImportError as e:
        raise RuntimeError(
            "Could not load a PDF engine. From the backend folder run: pip install -r requirements.txt"
        ) from e

    from pathlib import Path

    html_string = _story_safe_html(html_string)
    mediabox = fitz.paper_rect("a4")
    where = _story_content_rect(mediabox, html_string)
    buf = BytesIO()
    writer = fitz.DocumentWriter(buf)
    root = Path(base_url)
    kwargs: dict[str, Any] = {"html": html_string}
    if root.is_dir():
        kwargs["archive"] = fitz.Archive(str(root))
    story = fitz.Story(**kwargs)
    more = 1
    max_pages = 80
    page_n = 0
    while more:
        page_n += 1
        if page_n > max_pages:
            raise RuntimeError(
                "PDF layout exceeded a safe page limit (PyMuPDF). "
                "Run the API in Docker so WeasyPrint can render this document."
            )
        dev = writer.begin_page(mediabox)
        more, _ = story.place(where)
        story.draw(dev)
        writer.end_page()
    writer.close()
    return buf.getvalue()


def _log_story_fallback_once(reason: str, exc: BaseException) -> None:
    global _STORY_FALLBACK_WARNED
    if _STORY_FALLBACK_WARNED:
        return
    _STORY_FALLBACK_WARNED = True
    logger.warning(
        "%s; using PyMuPDF Story fallback (invoice/BL table borders may be narrower than design). "
        "%s: %s",
        reason,
        type(exc).__name__,
        exc,
    )


def _pdf_via_weasyprint_http(html_string: str, resolved_base: str, service_url: str) -> bytes:
    """Render PDF via internal WeasyPrint Docker service (POST /render)."""
    import httpx

    base = service_url.rstrip("/")
    r = httpx.post(
        f"{base}/render",
        json={"html": html_string, "base_url": resolved_base},
        timeout=120.0,
    )
    r.raise_for_status()
    data = r.content
    if len(data) < 8 or not data.startswith(b"%PDF"):
        raise RuntimeError("WeasyPrint service response was not a valid PDF")
    return data


def html_to_pdf(html_string: str, *, base_url: str | None = None) -> bytes:
    from pathlib import Path

    from app.config import get_settings

    settings = get_settings()
    mode = settings.pdf_engine
    _base = Path(__file__).resolve().parent.parent / "document_templates" / "html"
    resolved_base = base_url or str(_base)

    if mode == "story":
        return _html_to_pdf_pymupdf(html_string, base_url=resolved_base)

    svc = (settings.weasyprint_service_url or "").strip().rstrip("/")
    if svc:
        try:
            return _pdf_via_weasyprint_http(html_string, resolved_base, svc)
        except Exception as e:
            if mode == "weasyprint":
                raise RuntimeError(
                    f"PDF_ENGINE=weasyprint but the WeasyPrint service at {svc!r} failed "
                    f"(fix the sidecar or unset WEASYPRINT_SERVICE_URL to use in-process WeasyPrint). "
                    f"Original error: {e}"
                ) from e
            _log_story_fallback_once(f"WeasyPrint service at {svc!r} failed", e)

    try:
        from weasyprint import HTML
    except (ImportError, OSError) as e:
        if mode == "weasyprint":
            raise RuntimeError(
                "PDF_ENGINE=weasyprint but WeasyPrint could not be loaded in this process. "
                "Set WEASYPRINT_SERVICE_URL to the Docker sidecar (see docker-compose), "
                "or install Cairo/Pango/GTK, or set PDF_ENGINE=auto for Story fallback. "
                f"Original error: {e}"
            ) from e
        _log_story_fallback_once("WeasyPrint unavailable", e)
        return _html_to_pdf_pymupdf(html_string, base_url=resolved_base)

    buf = BytesIO()
    try:
        HTML(string=html_string, base_url=resolved_base).write_pdf(target=buf)
    except OSError as e:
        if mode == "weasyprint":
            raise RuntimeError(
                "PDF_ENGINE=weasyprint but WeasyPrint failed to write the PDF in this process. "
                "Set WEASYPRINT_SERVICE_URL to the Docker sidecar or install Cairo/Pango. "
                f"Original error: {e}"
            ) from e
        _log_story_fallback_once("WeasyPrint write_pdf failed", e)
        return _html_to_pdf_pymupdf(html_string, base_url=resolved_base)

    return buf.getvalue()
