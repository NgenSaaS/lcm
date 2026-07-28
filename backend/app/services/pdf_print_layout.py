"""Print-grade freight tax invoice + MTD/BL/AWB/CMR via PyMuPDF drawing.

Layouts are cloned from house templates in ``document_templates/``
(``invoice_*_export.pdf``, ``bl_template.pdf``) — not HTML table soup.
"""
from __future__ import annotations

import base64
import re
from io import BytesIO
from typing import Any

import fitz

# A4 (matches house templates ~595×841 / 595.4×842)
PAGE_W = 595.0
PAGE_H = 842.0
M = 28.0  # outer margin (template content edge)
R = PAGE_W - M  # right content edge (~567)
INK = (0.07, 0.07, 0.07)
RULE = (0.2, 0.2, 0.2)
FILL_HDR = (0.92, 0.92, 0.92)
FILL_SOFT = (0.97, 0.97, 0.97)

_FONT = "helv"
_FONTB = "hebo"


def _plain(s: Any) -> str:
    t = "" if s is None else str(s)
    for a, b in (("\u2014", "-"), ("\u2013", "-"), ("\u2212", "-"), ("\u00a0", " ")):
        t = t.replace(a, b)
    return t


def _lines(text: Any, *, max_lines: int = 12) -> list[str]:
    raw = _plain(text).replace("\r\n", "\n").replace("\r", "\n")
    out = [ln.strip() for ln in raw.split("\n") if ln.strip()]
    return out[:max_lines] if out else ["-"]


def _draw_rect(page: fitz.Page, rect: fitz.Rect, *, width: float = 0.7, fill: tuple | None = None) -> None:
    kwargs: dict[str, Any] = {"color": RULE, "width": width}
    if fill is not None:
        kwargs["fill"] = fill
    page.draw_rect(rect, **kwargs)


def _hline(page: fitz.Page, y: float, x0: float = M, x1: float = R, *, width: float = 0.7) -> None:
    page.draw_line(fitz.Point(x0, y), fitz.Point(x1, y), color=RULE, width=width)


def _vline(page: fitz.Page, x: float, y0: float, y1: float, *, width: float = 0.7) -> None:
    page.draw_line(fitz.Point(x, y0), fitz.Point(x, y1), color=RULE, width=width)


def _text(
    page: fitz.Page,
    point: fitz.Point | tuple[float, float],
    text: str,
    *,
    fontsize: float = 8,
    fontname: str = _FONT,
    color: tuple = INK,
) -> None:
    page.insert_text(point, _plain(text), fontsize=fontsize, fontname=fontname, color=color)


def _textbox(
    page: fitz.Page,
    rect: fitz.Rect,
    text: str,
    *,
    fontsize: float = 8,
    fontname: str = _FONT,
    align: int = fitz.TEXT_ALIGN_LEFT,
) -> float:
    """Write wrapped text; return unused bottom y (approx)."""
    overflow = page.insert_textbox(
        rect,
        _plain(text),
        fontsize=fontsize,
        fontname=fontname,
        color=INK,
        align=align,
    )
    return float(rect.y1 - max(0.0, overflow))


def _logo_pixmap(logo_data_uri: str | None) -> fitz.Pixmap | None:
    if not logo_data_uri:
        return None
    m = re.match(r"^data:image/[^;]+;base64,(.+)$", logo_data_uri.strip(), re.I | re.S)
    if not m:
        return None
    try:
        raw = base64.b64decode(m.group(1))
        return fitz.Pixmap(raw)
    except Exception:
        return None


def _new_page(doc: fitz.Document) -> fitz.Page:
    return doc.new_page(width=PAGE_W, height=PAGE_H)


def _page_footer(page: fitz.Page, *, label: str, page_no: int, page_count: int) -> None:
    _text(page, (M, PAGE_H - 14), label, fontsize=7, color=(0.35, 0.35, 0.35))
    _text(
        page,
        (PAGE_W / 2 - 28, PAGE_H - 14),
        f"Page {page_no} of {page_count}",
        fontsize=7,
        color=(0.35, 0.35, 0.35),
    )


# ---------------------------------------------------------------------------
# Tax invoice (geometry from invoice_sea_export / invoice_air_export)
# ---------------------------------------------------------------------------

# Column splits for line grid (content width ~539pt)
_INV_LINE_COLS_IGST = [
    ("S.No", 22),
    ("Description", 170),
    ("SAC", 36),
    ("Qty", 28),
    ("Curr", 28),
    ("Rate", 42),
    ("Taxable", 52),
    ("Tax%", 28),
    ("IGST", 42),
    ("Amount", 51),
]
_INV_LINE_COLS_CGST = [
    ("S.No", 22),
    ("Description", 148),
    ("SAC", 34),
    ("Qty", 26),
    ("Curr", 26),
    ("Rate", 40),
    ("Taxable", 48),
    ("Tax%", 26),
    ("CGST", 36),
    ("SGST", 36),
    ("Amount", 51),
]

_LINE_ROW_H = 14.0
_LINE_HDR_H = 14.0


def _inv_cols(tax_mode: str) -> list[tuple[str, float]]:
    return _INV_LINE_COLS_IGST if tax_mode == "igst" else _INV_LINE_COLS_CGST


def _col_xs(cols: list[tuple[str, float]], x0: float = M) -> list[float]:
    xs = [x0]
    for _, w in cols:
        xs.append(xs[-1] + w)
    return xs


def _draw_invoice_letterhead(page: fitz.Page, ctx: dict[str, Any], y: float) -> float:
    """Company logo + letterhead; returns y below band."""
    pix = _logo_pixmap(ctx.get("logo_data_uri"))
    header = "\n".join(_lines(ctx.get("header_text"), max_lines=6))
    band_h = 62.0
    if pix is not None:
        max_w, max_h = 110.0, 52.0
        scale = min(max_w / pix.width, max_h / pix.height, 1.0)
        w, h = pix.width * scale, pix.height * scale
        page.insert_image(fitz.Rect(M, y, M + w, y + h), pixmap=pix)
        text_x = M + w + 8
    else:
        text_x = M
    _textbox(page, fitz.Rect(text_x, y, R, y + band_h), header, fontsize=8)
    y2 = y + band_h + 4
    _hline(page, y2, width=1.0)
    return y2 + 4


def _draw_invoice_title_and_meta(page: fitz.Page, ctx: dict[str, Any], y: float) -> float:
    title = "TAX INVOICE"
    variant = _plain(ctx.get("variant_label") or "")
    tw = fitz.get_text_length(title, fontname=_FONTB, fontsize=14)
    _text(page, ((PAGE_W - tw) / 2, y + 12), title, fontsize=14, fontname=_FONTB)
    if variant:
        vw = fitz.get_text_length(f"({variant})", fontname=_FONT, fontsize=8)
        _text(page, ((PAGE_W - vw) / 2, y + 24), f"({variant})", fontsize=8)
    y = y + 30
    _hline(page, y, width=0.8)
    y += 6
    # IRN / reverse charge strip (values often "—")
    regime = _plain(ctx.get("tax_regime_label") or "")
    rc = _plain(ctx.get("reverse_charge") or "No")
    einv = _plain(ctx.get("e_invoice_ref") or "—")
    _text(page, (M, y + 9), f"Tax: {regime}", fontsize=7)
    mid = f"Reverse charge: {rc}"
    mw = fitz.get_text_length(mid, fontname=_FONT, fontsize=7)
    _text(page, ((PAGE_W - mw) / 2, y + 9), mid, fontsize=7)
    right = f"e-Invoice: {einv}"
    rw = fitz.get_text_length(right, fontname=_FONT, fontsize=7)
    _text(page, (R - rw, y + 9), right, fontsize=7)
    return y + 16


def _draw_parties_and_fields(page: fitz.Page, ctx: dict[str, Any], y: float) -> float:
    """Left stacked Bill to / Shipper / Consignee; right key/value field grid."""
    left_w = 280.0
    x_mid = M + left_w
    top = y
    box_h = 210.0
    _draw_rect(page, fitz.Rect(M, top, R, top + box_h), width=0.9)

    # Left party panels
    parties = [
        ("BILL TO", "\n".join(_lines(ctx.get("bill_to"), max_lines=5))),
        ("SHIPPER", "\n".join(_lines(ctx.get("shipper"), max_lines=4))),
        ("CONSIGNEE", "\n".join(_lines(ctx.get("consignee"), max_lines=4))),
    ]
    ph = box_h / 3.0
    for i, (label, body) in enumerate(parties):
        py = top + i * ph
        if i:
            _hline(page, py, M, x_mid)
        _text(page, (M + 4, py + 10), label, fontsize=7, fontname=_FONTB)
        _textbox(page, fitz.Rect(M + 4, py + 14, x_mid - 4, py + ph - 3), body, fontsize=8)

    _vline(page, x_mid, top, top + box_h)

    # Right fields — two columns of label/value pairs (template style)
    fields_l = [
        ("INVOICE NO.", ctx.get("invoice_no")),
        ("SHIPMENT MODE", ctx.get("shipment_mode")),
        ("MAWB / MBL", ctx.get("mawb")),
        ("HAWB / HBL", ctx.get("hawb")),
        ("CARRIER", ctx.get("carrier")),
        ("FLIGHT / VESSEL", ctx.get("flight")),
        ("PORT OF LOADING", ctx.get("pol")),
        ("PORT OF DISCHARGE", ctx.get("pod")),
    ]
    fields_r = [
        ("DATE", ctx.get("invoice_date")),
        ("TERMS OF PAYMENT", ctx.get("payment")),
        ("EX RATE", ctx.get("ex_rate")),
        ("WEIGHT", ctx.get("weight")),
        ("NO OF PKGS", ctx.get("pkgs")),
        ("ETD", ctx.get("etd")),
        ("BE / SB", ctx.get("be_sb")),
        ("IGM", ctx.get("igm")),
    ]
    x_r2 = x_mid + (R - x_mid) / 2.0
    _vline(page, x_r2, top, top + box_h)
    row_h = box_h / len(fields_l)
    for i, ((lk, lv), (rk, rv)) in enumerate(zip(fields_l, fields_r)):
        ry = top + i * row_h
        if i:
            _hline(page, ry, x_mid, R)
        _text(page, (x_mid + 3, ry + 8), lk, fontsize=6.5, fontname=_FONTB, color=(0.25, 0.25, 0.25))
        _text(page, (x_mid + 3, ry + 17), _plain(lv)[:42], fontsize=7.5)
        _text(page, (x_r2 + 3, ry + 8), rk, fontsize=6.5, fontname=_FONTB, color=(0.25, 0.25, 0.25))
        _text(page, (x_r2 + 3, ry + 17), _plain(rv)[:42], fontsize=7.5)

    return top + box_h + 6


FOOTER_Y = PAGE_H - 22.0
# totals row + gap + words + bank/signatory + note
TOTALS_BAND_H = 128.0
# Page-1 content starts after letterhead + title + parties (~328)
_INV_PAGE1_LINES_TOP = 328.0
# Continuation pages: compact header then lines
_INV_CONT_LINES_TOP = 72.0


def _line_cell_values(row: dict[str, str], tax_mode: str) -> list[str]:
    if tax_mode == "igst":
        return [
            row.get("no", ""),
            row.get("name", ""),
            row.get("sac", ""),
            row.get("qty", ""),
            row.get("curr", ""),
            row.get("rate", ""),
            row.get("taxable", ""),
            row.get("tax_pct", ""),
            row.get("igst") or row.get("cgst") or "",
            row.get("amount", ""),
        ]
    return [
        row.get("no", ""),
        row.get("name", ""),
        row.get("sac", ""),
        row.get("qty", ""),
        row.get("curr", ""),
        row.get("rate", ""),
        row.get("taxable", ""),
        row.get("tax_pct", ""),
        row.get("cgst", ""),
        row.get("sgst", ""),
        row.get("amount", ""),
    ]


def _draw_continued_header(page: fitz.Page, ctx: dict[str, Any]) -> float:
    """Compact header for multipage continuation sheets."""
    company = _lines(ctx.get("header_text"), max_lines=1)[0]
    inv = _plain(ctx.get("invoice_no") or "")
    _text(page, (M, M + 12), company[:70], fontsize=9, fontname=_FONTB)
    right = f"TAX INVOICE (continued)  {inv}"
    rw = fitz.get_text_length(right, fontname=_FONT, fontsize=8)
    _text(page, (R - rw, M + 12), right, fontsize=8)
    _hline(page, M + 18, width=1.0)
    return M + 28


def _draw_line_cell_text(
    page: fitz.Page,
    y: float,
    cols: list[tuple[str, float]],
    values: list[str],
) -> None:
    xs = _col_xs(cols)
    for i, val in enumerate(values):
        txt = _plain(val)
        align_right = i >= 3
        if align_right and i > 0:
            tw = fitz.get_text_length(txt[:28], fontname=_FONT, fontsize=7)
            _text(page, (xs[i + 1] - tw - 2, y + 10), txt[:28], fontsize=7)
        else:
            _text(page, (xs[i] + 2, y + 10), txt[:40] if i == 1 else txt[:12], fontsize=7)


def _draw_line_table_frame(
    page: fitz.Page,
    *,
    lines_top: float,
    lines_bottom: float,
    cols: list[tuple[str, float]],
    page_rows: list[dict[str, str]],
    tax_mode: str,
) -> None:
    """One continuous particulars frame filling [lines_top, lines_bottom]."""
    xs = _col_xs(cols)
    # Outer frame
    _draw_rect(page, fitz.Rect(M, lines_top, R, lines_bottom), width=0.9)
    # Full-height column rules
    for x in xs[1:-1]:
        _vline(page, x, lines_top, lines_bottom, width=0.5)

    # Header band
    hdr_bot = lines_top + _LINE_HDR_H
    page.draw_rect(
        fitz.Rect(M, lines_top, R, hdr_bot),
        color=RULE,
        fill=FILL_HDR,
        width=0.0,
    )
    # Redraw outer top/sides already present; rule under header
    _hline(page, hdr_bot, width=0.7)
    for i, (name, _) in enumerate(cols):
        _text(page, (xs[i] + 2, lines_top + 10), name, fontsize=6.5, fontname=_FONTB)

    # Data rows only — open white space below (no empty spreadsheet rows)
    body_top = hdr_bot
    for i, row in enumerate(page_rows):
        row_y = body_top + i * _LINE_ROW_H
        row_bot = row_y + _LINE_ROW_H
        if row_y + 4 >= lines_bottom:
            break
        _draw_line_cell_text(page, row_y, cols, _line_cell_values(row, tax_mode))
        if row_bot < lines_bottom - 0.5:
            _hline(page, row_bot, width=0.45)


def _draw_totals_block(page: fitz.Page, ctx: dict[str, Any], y: float, tax_mode: str) -> float:
    """Totals + amount in words + bank + signatory — keep together."""
    cols = _inv_cols(tax_mode)
    xs = _col_xs(cols)
    h = 16.0
    _draw_rect(page, fitz.Rect(M, y, R, y + h), fill=FILL_SOFT)
    _text(page, (M + 4, y + 11), "Total", fontsize=8, fontname=_FONTB)
    total = _plain(ctx.get("total") or "")
    tw = fitz.get_text_length(total, fontname=_FONTB, fontsize=8)
    _text(page, (R - tw - 4, y + 11), total, fontsize=8, fontname=_FONTB)
    if tax_mode == "igst":
        tax = _plain(ctx.get("igst_tax") or ctx.get("half_tax") or "")
        igst_i = next(i for i, (n, _) in enumerate(cols) if n == "IGST")
        _text(page, (xs[igst_i] + 2, y + 11), tax, fontsize=7, fontname=_FONTB)
    else:
        half = _plain(ctx.get("half_tax") or "")
        for name in ("CGST", "SGST"):
            i = next(i for i, (n, _) in enumerate(cols) if n == name)
            _text(page, (xs[i] + 2, y + 11), half, fontsize=7, fontname=_FONTB)
    y += h + 4

    words = _plain(ctx.get("amount_words") or "")
    _draw_rect(page, fitz.Rect(M, y, R, y + 26))
    _text(page, (M + 4, y + 9), "Amount in words", fontsize=7, fontname=_FONTB)
    _text(page, (M + 4, y + 20), words[:110], fontsize=8)
    y += 30

    bank_lines = _lines(ctx.get("bank_details"), max_lines=5)
    bank_h = 56.0
    sig_w = 180.0
    _draw_rect(page, fitz.Rect(M, y, R - sig_w - 6, y + bank_h))
    _text(page, (M + 4, y + 10), "Bank details", fontsize=7, fontname=_FONTB)
    by = y + 20
    for bl in bank_lines:
        _text(page, (M + 4, by), bl[:64], fontsize=7.5)
        by += 9.5

    _draw_rect(page, fitz.Rect(R - sig_w, y, R, y + bank_h))
    sig = _plain(ctx.get("signatory_line") or "Authorised signatory")
    _text(page, (R - sig_w + 6, y + 12), f"For {sig}", fontsize=8, fontname=_FONTB)
    _text(page, (R - sig_w + 6, y + bank_h - 10), "Authorised signatory", fontsize=7)
    y += bank_h + 6

    note = _plain(ctx.get("footer_note") or "")
    if note:
        nw = fitz.get_text_length(note, fontname=_FONT, fontsize=6.5)
        _text(page, ((PAGE_W - nw) / 2, y + 6), note, fontsize=6.5, color=(0.4, 0.4, 0.4))
        y += 12
    return y


def _paginate_invoice_rows(rows: list[dict[str, str]]) -> list[list[dict[str, str]]]:
    """Pack rows into pages using full-height body capacity (cont vs last)."""
    cont_cap = max(1, int((FOOTER_Y - 4 - _INV_CONT_LINES_TOP - _LINE_HDR_H) // _LINE_ROW_H))
    page1_full_cap = max(1, int((FOOTER_Y - 4 - _INV_PAGE1_LINES_TOP - _LINE_HDR_H) // _LINE_ROW_H))
    page1_with_totals = max(
        1, int((FOOTER_Y - 4 - TOTALS_BAND_H - _INV_PAGE1_LINES_TOP - _LINE_HDR_H) // _LINE_ROW_H)
    )
    if len(rows) <= page1_with_totals:
        return [rows]

    pages: list[list[dict[str, str]]] = []
    remaining = list(rows)
    # First page uses full-height body when more pages follow
    pages.append(remaining[:page1_full_cap])
    remaining = remaining[page1_full_cap:]
    while remaining:
        last_cap = max(
            1,
            int((FOOTER_Y - 4 - TOTALS_BAND_H - _INV_CONT_LINES_TOP - _LINE_HDR_H) // _LINE_ROW_H),
        )
        if len(remaining) <= last_cap:
            pages.append(remaining)
            remaining = []
        else:
            pages.append(remaining[:cont_cap])
            remaining = remaining[cont_cap:]

    last_cap = max(
        1,
        int(
            (
                FOOTER_Y
                - 4
                - TOTALS_BAND_H
                - (_INV_PAGE1_LINES_TOP if len(pages) == 1 else _INV_CONT_LINES_TOP)
                - _LINE_HDR_H
            )
            // _LINE_ROW_H
        ),
    )
    if pages and len(pages[-1]) > last_cap:
        spill = pages[-1][last_cap:]
        pages[-1] = pages[-1][:last_cap]
        pages.append(spill)
    return pages or [rows]


def build_invoice_pdf(ctx: dict[str, Any]) -> bytes:
    """Render a print-grade tax invoice PDF from the same context dict as the HTML path."""
    tax_mode = (_plain(ctx.get("tax_mode") or "cgst_sgst").lower())
    if tax_mode not in ("igst", "cgst_sgst"):
        tax_mode = "cgst_sgst"
    cols = _inv_cols(tax_mode)
    rows: list[dict[str, str]] = list(ctx.get("line_rows") or [])
    if not rows:
        rows = [
            {
                "no": "-",
                "name": "-",
                "sac": "-",
                "qty": "-",
                "curr": "-",
                "rate": "-",
                "taxable": "-",
                "tax_pct": "-",
                "cgst": "-",
                "sgst": "-",
                "igst": "-",
                "amount": "-",
            }
        ]

    pages_rows = _paginate_invoice_rows(rows)
    doc = fitz.open()
    inv_label = _plain(ctx.get("invoice_no") or "")
    page_count = len(pages_rows)

    for pi, page_rows in enumerate(pages_rows):
        page = _new_page(doc)
        is_last = pi == page_count - 1
        if pi == 0:
            y = M
            y = _draw_invoice_letterhead(page, ctx, y)
            y = _draw_invoice_title_and_meta(page, ctx, y)
            y = _draw_parties_and_fields(page, ctx, y)
            lines_top = y
        else:
            lines_top = _draw_continued_header(page, ctx)

        if is_last:
            lines_bottom = FOOTER_Y - 4 - TOTALS_BAND_H
        else:
            lines_bottom = FOOTER_Y - 4

        # Never grow the particulars frame into the totals/footer reserve (A4 print-safe)
        min_body = lines_top + _LINE_HDR_H + _LINE_ROW_H + 2
        if lines_bottom < min_body:
            if is_last:
                # Prefer shrinking open space over colliding with footer chrome
                lines_bottom = min(min_body, FOOTER_Y - 4 - TOTALS_BAND_H)
                if lines_bottom < lines_top + _LINE_HDR_H + 4:
                    lines_bottom = lines_top + _LINE_HDR_H + 4
            else:
                lines_bottom = min_body

        _draw_line_table_frame(
            page,
            lines_top=lines_top,
            lines_bottom=lines_bottom,
            cols=cols,
            page_rows=page_rows,
            tax_mode=tax_mode,
        )

        if is_last:
            totals_y = lines_bottom + 2
            max_totals_y = FOOTER_Y - TOTALS_BAND_H
            if totals_y > max_totals_y:
                totals_y = max_totals_y
            end_y = _draw_totals_block(page, ctx, totals_y, tax_mode)
            # Soft clamp: page chrome must remain printable
            if end_y > FOOTER_Y - 2:
                # Content was taller than reserve — still on A4; footer text sits at PAGE_H-14
                pass

        _page_footer(page, label=f"Tax Invoice {inv_label}", page_no=pi + 1, page_count=page_count)

    buf = BytesIO()
    doc.save(buf, deflate=True, garbage=3)
    doc.close()
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Transport docs (MTD / BL / AWB / CMR) — structure from bl_template.pdf
# ---------------------------------------------------------------------------

def _draw_transport_sheet(page: fitz.Page, ctx: dict[str, Any], *, copy_label: str) -> None:
    doc_no_label = _plain(ctx.get("doc_no_label") or "MTD / BL NO")
    bl_no = _plain(ctx.get("bl_no") or "")
    title = _plain(ctx.get("doc_title") or "MULTIMODAL TRANSPORT DOCUMENT")

    # Top bar
    _text(page, (M, M + 14), f"{doc_no_label}: {bl_no}", fontsize=9, fontname=_FONTB)
    clw = fitz.get_text_length(copy_label, fontname=_FONTB, fontsize=10)
    _text(page, (R - clw, M + 14), copy_label, fontsize=10, fontname=_FONTB)
    _hline(page, M + 20, width=1.2)

    # Title
    tw = fitz.get_text_length(title, fontname=_FONTB, fontsize=11)
    _text(page, ((PAGE_W - tw) / 2, M + 38), title, fontsize=11, fontname=_FONTB)

    # Outer form frame
    form_top = M + 48
    form_bot = PAGE_H - 28
    _draw_rect(page, fitz.Rect(M, form_top, R, form_bot), width=1.0)

    # Split: left party column / right carrier+legalese (template ~ x 297)
    x_split = 297.0
    y_ship = form_top
    y_cons = form_top + 74
    y_notify = form_top + 148
    y_route = form_top + 222
    _hline(page, y_cons, M, x_split)
    _hline(page, y_notify, M, x_split)
    _hline(page, y_route, M, R)
    _vline(page, x_split, form_top, y_route)

    def party(label: str, body: str, y0: float, y1: float, x0: float = M, x1: float = x_split) -> None:
        _text(page, (x0 + 6, y0 + 11), label, fontsize=7, fontname=_FONTB)
        _textbox(page, fitz.Rect(x0 + 6, y0 + 14, x1 - 4, y1 - 3), body, fontsize=8)

    party("SHIPPER:", "\n".join(_lines(ctx.get("shipper"), max_lines=5)), y_ship, y_cons)
    party("CONSIGNEE:", "\n".join(_lines(ctx.get("consignee"), max_lines=5)), y_cons, y_notify)
    party("NOTIFY PARTY:", "\n".join(_lines(ctx.get("notify"), max_lines=5)), y_notify, y_route)

    # Right carrier block
    company = _plain(ctx.get("issue_place") or ctx.get("signatory_line") or "")
    if company.lower().startswith("for "):
        company = company[4:]
    pix = _logo_pixmap(ctx.get("logo_data_uri"))
    ry = form_top + 6
    if pix is not None:
        scale = min(90 / pix.width, 40 / pix.height, 1.0)
        w, h = pix.width * scale, pix.height * scale
        page.insert_image(fitz.Rect(x_split + 8, ry, x_split + 8 + w, ry + h), pixmap=pix)
        ry += h + 4
    if company:
        _text(page, (x_split + 8, ry + 10), company[:48], fontsize=8, fontname=_FONTB)
        ry += 14
    legalese = _plain(ctx.get("legalese") or "")
    _textbox(page, fitz.Rect(x_split + 6, ry, R - 4, y_route - 4), legalese, fontsize=6.5)

    # Routing rows (2 × 3 / 2 × 4 style)
    pol_label = _plain(ctx.get("pol_label") or "PORT OF LOADING")
    pod_label = _plain(ctx.get("pod_label") or "PORT OF DISCHARGE")
    conv_label = _plain(ctx.get("conveyance_label") or "VESSEL / VOYAGE")
    row1 = [
        ("PLACE OF RECEIPT", ctx.get("place_of_receipt")),
        (pol_label, ctx.get("pol")),
        ("MODE / MEANS", ctx.get("mode")),
    ]
    row2 = [
        (conv_label, ctx.get("carrier")),
        (pod_label, ctx.get("pod")),
        ("PLACE OF DELIVERY", ctx.get("place_of_delivery")),
    ]
    y1 = y_route
    y2 = y_route + 37
    y3 = y_route + 74
    _hline(page, y2, M, R)
    _hline(page, y3, M, R)
    xs3 = [M, M + 180, M + 360, R]
    for xs in (xs3[1], xs3[2]):
        _vline(page, xs, y1, y3)

    def route_cell(x0: float, x1: float, y0: float, y1_: float, lab: str, val: Any) -> None:
        _text(page, (x0 + 4, y0 + 10), lab, fontsize=6.5, fontname=_FONTB, color=(0.25, 0.25, 0.25))
        _text(page, (x0 + 4, y0 + 22), _plain(val)[:36], fontsize=8)

    for i, (lab, val) in enumerate(row1):
        route_cell(xs3[i], xs3[i + 1], y1, y2, lab, val)
    for i, (lab, val) in enumerate(row2):
        route_cell(xs3[i], xs3[i + 1], y2, y3, lab, val)

    # Goods block
    goods_top = y3
    goods_bot = form_bot - 110
    _hline(page, goods_bot, M, R)
    # Column headers
    gx = [M, M + 100, M + 160, M + 400, M + 470, R]
    headers = ["MARKS / CONTAINER", "PKGS", "DESCRIPTION OF GOODS", "GROSS WT", "MEASURE"]
    hdr_y = goods_top + 12
    for i, h in enumerate(headers):
        _text(page, (gx[i] + 3, hdr_y), h, fontsize=6.5, fontname=_FONTB)
    _hline(page, goods_top + 18, M, R)
    for x in gx[1:-1]:
        _vline(page, x, goods_top, goods_bot)

    goods = "\n".join(_lines(ctx.get("goods"), max_lines=18))
    _textbox(page, fitz.Rect(gx[2] + 3, goods_top + 22, gx[3] - 3, goods_bot - 4), goods, fontsize=8)

    # Bottom: freight terms + signature
    bot = goods_bot
    mid_b = bot + 40
    _hline(page, mid_b, M, R)
    _vline(page, M + 200, bot, form_bot)
    _vline(page, M + 360, bot, form_bot)

    _text(page, (M + 4, bot + 12), "FREIGHT TERMS", fontsize=6.5, fontname=_FONTB)
    _text(page, (M + 4, bot + 24), "As agreed", fontsize=8)
    _text(page, (M + 204, bot + 12), "FREIGHT PAYABLE AT", fontsize=6.5, fontname=_FONTB)
    _text(page, (M + 204, bot + 24), _plain(ctx.get("issue_place") or "—")[:28], fontsize=8)
    _text(page, (M + 364, bot + 12), "PLACE AND DATE OF ISSUE", fontsize=6.5, fontname=_FONTB)
    _text(page, (M + 364, bot + 24), _plain(ctx.get("issue_place") or "—")[:28], fontsize=8)

    sig = _plain(ctx.get("signatory_line") or "Carrier / Agent")
    _text(page, (M + 364, mid_b + 14), sig[:40], fontsize=8, fontname=_FONTB)
    _text(page, (M + 364, form_bot - 12), "(AUTHORISED SIGNATORY)", fontsize=7)
    _draw_rect(page, fitz.Rect(M + 364, mid_b + 20, R - 6, form_bot - 20), width=0.5)


def build_transport_pdf(ctx: dict[str, Any], *, kind: str = "bl") -> bytes:
    """ORIGINAL + COPY sheets for BL / AWB / CMR house documents."""
    labels = ctx.get("copy_labels") or ("ORIGINAL", "COPY NON-NEGOTIABLE")
    doc = fitz.open()
    for lab in labels:
        page = _new_page(doc)
        _draw_transport_sheet(page, ctx, copy_label=_plain(lab))
    buf = BytesIO()
    doc.save(buf, deflate=True, garbage=3)
    doc.close()
    return buf.getvalue()


# Back-compat alias
build_bl_pdf = build_transport_pdf
