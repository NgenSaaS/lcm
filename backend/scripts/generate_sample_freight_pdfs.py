#!/usr/bin/env python3
"""Write print-verify tax invoice + BL/AWB/CMR PDFs (PyMuPDF print layout).

  python scripts/generate_sample_freight_pdfs.py
  python scripts/generate_sample_freight_pdfs.py -o sample_pdfs/print-verify
  python scripts/generate_sample_freight_pdfs.py --live-alpha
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


def _base_invoice_ctx(fc, *, variant: str, invoice_no: str, tax_mode: str = "igst"):
    header = (
        "Demo Logistics Pvt Ltd\n"
        "GSTIN: 27AAAAA0000A1Z5\n"
        "Regd Office: 100 Trade Centre, Mumbai 400001\n"
        "Tel: +91 22 0000 0000 | demo@example.com"
    )
    line = {
        "no": "1",
        "name": "International freight",
        "sac": "996511",
        "qty": fc.money_comma(1.0),
        "curr": "USD",
        "rate": fc.money_comma(1000.0),
        "taxable": fc.money_comma(1000.0),
        "tax_pct": fc.money_plain(18.0),
        "cgst": fc.money_comma(90.0),
        "sgst": fc.money_comma(90.0),
        "igst": fc.money_comma(180.0),
        "amount": fc.money_comma(1180.0),
    }
    return {
        "logo_data_uri": None,
        "header_text": header,
        "variant_label": fc.shipment_mode_label(variant),
        "reverse_charge": "No",
        "e_invoice_ref": "—",
        "tax_mode": tax_mode,
        "tax_regime_label": "IGST" if tax_mode == "igst" else "CGST + SGST",
        "bill_to": "ACME Imports Ltd\n12 Industrial Estate\nBengaluru 560001\nGSTIN: 29BBBBB1111B1Z1",
        "shipper": "ACME Imports Ltd\n12 Industrial Estate\nBengaluru 560001\nGSTIN: 29BBBBB1111B1Z1",
        "consignee": "Global Retail GmbH\nHafenstrasse 5\n20457 Hamburg\nGermany",
        "invoice_no": invoice_no,
        "invoice_date": "2026-05-06",
        "payment": "Bank transfer — 30 days",
        "shipment_mode": fc.shipment_mode_label(variant),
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
        "line_rows": [line],
        "subtotal": fc.money_comma(1000.0),
        "half_tax": fc.money_comma(180.0 if tax_mode == "igst" else 90.0),
        "igst_tax": fc.money_comma(180.0),
        "total": fc.money_comma(1180.0),
        "amount_words": fc.amount_in_words(1180.0, "USD"),
        "bank_details": "HDFC Bank\nA/c 1234567890\nIFSC: HDFC0001234\nUPI: demologistics@hdfcbank",
        "signatory_line": "Demo Logistics Pvt Ltd",
        "footer_note": "Sample PDF for print verification — not a real tax document.",
    }


def _write_transport(out: Path, fc, pdf_documents, *, kind: str, name: str) -> Path:
    from app.services.pdf_print_layout import build_transport_pdf

    meta = pdf_documents._TRANSPORT_DOC_META[kind]
    bl_ctx = {
        "copy_labels": ("ORIGINAL", "COPY NON-NEGOTIABLE"),
        "logo_data_uri": None,
        "bl_no": f"{kind.upper()}-SAMPLE-001",
        "shipper": "ACME Imports Ltd\nBengaluru 560001",
        "consignee": "Global Retail GmbH\nHamburg",
        "notify": "ACME Imports Ltd\nBengaluru 560001",
        "place_of_receipt": "BOM",
        "place_of_delivery": "FRA",
        "pol": "BOM",
        "pod": "FRA",
        "mode": fc.shipment_mode_label("air_export" if kind == "awb" else "sea_export"),
        "carrier": "LH Cargo / LH760",
        "goods": "Electronic assemblies\n\nRef. invoice INV-SAMPLE-001.\n\nPackages: 12 — Gross wt: 420.00 KGS",
        "legalese": pdf_documents.BL_LEGALESE,
        "signatory_line": "For Demo Logistics Pvt Ltd",
        "issue_place": "Mumbai",
        "doc_title": meta["doc_title"],
        "doc_no_label": meta["doc_no_label"],
        "conveyance_label": meta["conveyance_label"],
        "pol_label": meta["pol_label"],
        "pod_label": meta["pod_label"],
    }
    core = build_transport_pdf(bl_ctx, kind=kind)
    path = out / name
    path.write_bytes(_merge_bl_terms(core) if kind == "bl" else core)
    return path


def _generate_synthetic(out: Path) -> list[Path]:
    from app.services import pdf_freight_context as fc
    from app.services import pdf_documents
    from app.services.pdf_print_layout import build_invoice_pdf

    written: list[Path] = []

    short = _base_invoice_ctx(fc, variant="air_export", invoice_no="INV-AIR-SHORT")
    p = out / "invoice-air-short.pdf"
    p.write_bytes(build_invoice_pdf(short))
    written.append(p)

    sea = _base_invoice_ctx(fc, variant="sea_export", invoice_no="INV-SEA-001", tax_mode="cgst_sgst")
    sea["bill_to"] = "ACME Imports Ltd\nMumbai 400001\nGSTIN: 27CCCCC2222C1Z5"
    sea["pol"], sea["pod"] = "INNSA", "DEHAM"
    p = out / "invoice-sea.pdf"
    p.write_bytes(build_invoice_pdf(sea))
    written.append(p)

    multi = _base_invoice_ctx(fc, variant="air_export", invoice_no="INV-MULTIPAGE")
    rows = []
    sub = 0.0
    tax = 0.0
    for i in range(1, 36):
        taxable = 100.0 + i
        t = taxable * 0.18
        sub += taxable
        tax += t
        rows.append(
            {
                "no": str(i),
                "name": f"Line item {i} — freight / handling / documentation",
                "sac": "996511",
                "qty": fc.money_comma(1.0),
                "curr": "USD",
                "rate": fc.money_comma(taxable),
                "taxable": fc.money_comma(taxable),
                "tax_pct": fc.money_plain(18.0),
                "cgst": fc.money_comma(t / 2),
                "sgst": fc.money_comma(t / 2),
                "igst": fc.money_comma(t),
                "amount": fc.money_comma(taxable + t),
            }
        )
    multi["line_rows"] = rows
    multi["subtotal"] = fc.money_comma(sub)
    multi["half_tax"] = fc.money_comma(tax)
    multi["igst_tax"] = fc.money_comma(tax)
    multi["total"] = fc.money_comma(sub + tax)
    multi["amount_words"] = fc.amount_in_words(sub + tax, "USD")
    p = out / "invoice-multipage.pdf"
    p.write_bytes(build_invoice_pdf(multi))
    written.append(p)

    p2 = out / "sample_invoice.pdf"
    p2.write_bytes((out / "invoice-air-short.pdf").read_bytes())
    written.append(p2)

    written.append(_write_transport(out, fc, pdf_documents, kind="bl", name="bl-mtd.pdf"))
    written.append(_write_transport(out, fc, pdf_documents, kind="awb", name="awb.pdf"))
    written.append(_write_transport(out, fc, pdf_documents, kind="cmr", name="cmr.pdf"))
    bl_legacy = out / "sample_bl.pdf"
    bl_legacy.write_bytes((out / "bl-mtd.pdf").read_bytes())
    written.append(bl_legacy)
    return written


def _generate_live_alpha(out: Path) -> list[Path]:
    from app.database import SessionLocal
    from app.services import pdf_documents
    from app.tenant_context import set_tenant_context, clear_tenant_context
    from sqlalchemy import select, text
    from app.models import Tenant

    written: list[Path] = []
    db = SessionLocal()
    try:
        row = db.scalars(select(Tenant).where(Tenant.slug == "alpha")).first()
        if not row:
            print("WARN: alpha tenant not found — skip live pack")
            return written
        set_tenant_context(tenant_id=row.id, tenant_slug="alpha")
        try:
            db.execute(text("SELECT set_config('app.tenant_id', :tid, true)"), {"tid": row.id})
        except Exception:
            pass
        for inv_id, label in (
            ("alpha_sample_inv_paid", "live-alpha-inv-paid"),
            ("alpha_sample_inv_pending", "live-alpha-inv-pending"),
        ):
            try:
                inv_pdf = pdf_documents.build_invoice_pdf_bytes(db, inv_id)
                bl_pdf = pdf_documents.build_bl_pdf_bytes(db, inv_id, kind="bl")
            except Exception as exc:
                print(f"WARN: live {inv_id}: {exc}")
                continue
            ip = out / f"{label}-invoice.pdf"
            bp = out / f"{label}-bl.pdf"
            ip.write_bytes(inv_pdf)
            bp.write_bytes(bl_pdf)
            written.extend([ip, bp])
            print(f"Wrote {ip}")
            print(f"Wrote {bp}")
    finally:
        clear_tenant_context()
        db.close()
    return written


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate sample invoice + BL PDFs")
    parser.add_argument(
        "-o",
        "--output-dir",
        type=Path,
        default=ROOT / "sample_pdfs" / "print-verify",
        help="Directory to write PDFs into (created if missing)",
    )
    parser.add_argument(
        "--live-alpha",
        action="store_true",
        help="Also render seeded alpha_sample_inv_* invoices from the database",
    )
    args = parser.parse_args()
    out: Path = args.output_dir.resolve()
    out.mkdir(parents=True, exist_ok=True)

    # Force print layout (ignore shell PDF_ENGINE=weasyprint/story)
    os.environ["PDF_ENGINE"] = "auto"

    for path in _generate_synthetic(out):
        print(f"Wrote {path}")

    if args.live_alpha:
        _generate_live_alpha(out)

    print(f"Done — open PDFs under {out}")


if __name__ == "__main__":
    main()
