#!/usr/bin/env python3
"""Write sample tax invoice + BL PDFs for layout verification (no database).

Run from repo root:
  python backend/scripts/generate_sample_freight_pdfs.py
Or from backend folder:
  python scripts/generate_sample_freight_pdfs.py

Output defaults to ``backend/sample_pdfs/`` (override with ``-o``).
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)


def _merge_bl_terms(core: bytes) -> bytes:
    from app.services import pdf_documents

    terms = pdf_documents._terms_page_pdf_bytes()
    if not terms:
        return core
    return pdf_documents.merge_pdf_bytes(core, terms)


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate sample invoice + BL PDFs")
    parser.add_argument(
        "-o",
        "--output-dir",
        type=Path,
        default=ROOT / "sample_pdfs",
        help="Directory to write PDFs into (created if missing)",
    )
    args = parser.parse_args()
    out: Path = args.output_dir.resolve()
    out.mkdir(parents=True, exist_ok=True)

    from app.services import pdf_freight_context as fc
    from app.services import pdf_documents
    from app.services.pdf_html_engine import html_to_pdf, render_bl_html, render_invoice_html

    invoice_ctx = {
        "logo_data_uri": None,
        "header_text": "Demo Logistics Pvt Ltd\nGSTIN: 27AAAAA0000A1Z5\nRegd Office: 100 Trade Centre, Mumbai 400001\nTel: +91 22 0000 0000 | demo@example.com",
        "variant_label": fc.shipment_mode_label("air_export"),
        "reverse_charge": "No",
        "e_invoice_ref": "—",
        "bill_to": "ACME Imports Ltd\n12 Industrial Estate\nBengaluru 560001\nGSTIN: 29BBBBB1111B1Z1",
        "shipper": "ACME Imports Ltd\n12 Industrial Estate\nBengaluru 560001",
        "consignee": "Global Retail GmbH\nHafenstrasse 5\n20457 Hamburg\nGermany",
        "invoice_no": "INV-SAMPLE-001",
        "invoice_date": "2026-05-06",
        "payment": "Bank transfer — 30 days",
        "shipment_mode": fc.shipment_mode_label("air_export"),
        "mawb": "176-12345678",
        "hawb": "HAWB-7788",
        "igm": "—",
        "ex_rate": "1",
        "be_sb": "—",
        "carrier": "LH Cargo",
        "flight": "LH760 / 08-May-2026",
        "pol": "BOM",
        "pod": "FRA",
        "etd": "2026-05-08",
        "weight": "420.00 KGS",
        "pkgs": "12",
        "line_rows": [
            {
                "no": "1",
                "name": "International air freight — BOM/FRA",
                "sac": "996511",
                "qty": fc.money_comma(420.0),
                "curr": "USD",
                "rate": fc.money_comma(2.85),
                "taxable": fc.money_comma(1197.0),
                "tax_pct": fc.money_plain(18.0),
                "cgst": fc.money_comma(107.73),
                "sgst": fc.money_comma(107.73),
                "amount": fc.money_comma(1412.46),
            },
            {
                "no": "2",
                "name": "Fuel surcharge (FSC)",
                "sac": "996511",
                "qty": fc.money_comma(1.0),
                "curr": "USD",
                "rate": fc.money_comma(150.0),
                "taxable": fc.money_comma(150.0),
                "tax_pct": fc.money_plain(18.0),
                "cgst": fc.money_comma(13.5),
                "sgst": fc.money_comma(13.5),
                "amount": fc.money_comma(177.0),
            },
        ],
        "subtotal": fc.money_comma(1347.0),
        "half_tax": fc.money_comma(121.23),
        "total": fc.money_comma(1589.46),
        "amount_words": fc.amount_in_words(1589.46, "USD"),
        "bank_details": pdf_documents.DEFAULT_BANK_DETAILS,
        "footer_note": "Sample PDF for layout verification only — not a real tax document.",
    }

    inv_pdf = html_to_pdf(render_invoice_html(invoice_ctx))
    inv_path = out / "sample_invoice.pdf"
    inv_path.write_bytes(inv_pdf)

    hdr = invoice_ctx["header_text"]
    shipper = "\n".join(hdr.splitlines()[:8])
    goods = (
        "Electronic assemblies — HS 8542\n\n"
        "Ref. invoice INV-SAMPLE-001.\n\n"
        "Packages: 12 — Gross wt: 420.00 KGS"
    )
    bl_ctx = {
        "copy_labels": ("ORIGINAL", "COPY NON-NEGOTIABLE"),
        "logo_data_uri": None,
        "header_text": hdr,
        "bl_no": "INV-SAMPLE-001",
        "shipper": shipper,
        "consignee": invoice_ctx["consignee"],
        "notify": "ACME Imports Ltd\n12 Industrial Estate\nBengaluru 560001",
        "place_of_receipt": "BOM",
        "place_of_delivery": "FRA",
        "pol": "BOM",
        "pod": "FRA",
        "mode": fc.shipment_mode_label("air_export"),
        "carrier": "LH Cargo / LH760",
        "goods": goods,
        "legalese": pdf_documents.BL_LEGALESE,
        "signatory_line": f"For {hdr.splitlines()[0].strip()}",
    }
    core = html_to_pdf(render_bl_html(bl_ctx))
    bl_path = out / "sample_bl.pdf"
    bl_path.write_bytes(_merge_bl_terms(core))

    print(f"Wrote {inv_path}")
    print(f"Wrote {bl_path}")
    if pdf_documents._terms_page_pdf_bytes():
        print("(BL includes terms appendix from document_templates/bl_template.pdf when present.)")
    else:
        print("(BL is core pages only; add document_templates/bl_template.pdf for terms appendix.)")


if __name__ == "__main__":
    main()
