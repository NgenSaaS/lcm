"""Compliance toolkit VAS — validators, HS helper, readiness, pack PDF (no ICEGATE)."""
from __future__ import annotations

import json
import logging
import re
from functools import lru_cache
from pathlib import Path
from typing import Any

from sqlalchemy.orm import Session

from app.models.client import Client
from app.models.enquiry import Enquiry
from app.models.settings import UiSettings
from app.tenant_context import DEFAULT_TENANT_ID, get_current_tenant_id

_log = logging.getLogger(__name__)

_HS_PATH = Path(__file__).resolve().parents[2] / "data" / "hs_codes_sample.json"

# India GSTIN: 2-digit state + 10-char PAN + entity + Z + checksum
_GSTIN_RE = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")
_IEC_RE = re.compile(r"^[0-9A-Z]{10}$")

_GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"


def _tid() -> str:
    return get_current_tenant_id() or DEFAULT_TENANT_ID


def gstin_checksum_char(body14: str) -> str:
    """Compute GSTIN checksum character for the first 14 characters (uppercase)."""
    factor = 2
    total = 0
    for ch in reversed(body14.upper()):
        code = _GSTIN_CHARS.index(ch)
        product = code * factor
        # sum of digits of product in base 36
        total += (product // 36) + (product % 36)
        factor = 1 if factor == 2 else 2
    check = (36 - (total % 36)) % 36
    return _GSTIN_CHARS[check]


def validate_gstin(value: str | None) -> dict[str, Any]:
    raw = (value or "").strip().upper().replace(" ", "")
    if not raw:
        return {"ok": True, "empty": True, "normalized": "", "message": None}
    if len(raw) != 15:
        return {"ok": False, "empty": False, "normalized": raw, "message": "GSTIN must be 15 characters"}
    if not _GSTIN_RE.match(raw):
        return {"ok": False, "empty": False, "normalized": raw, "message": "GSTIN format is invalid"}
    expected = gstin_checksum_char(raw[:14])
    if raw[14] != expected:
        return {
            "ok": False,
            "empty": False,
            "normalized": raw,
            "message": f"GSTIN checksum mismatch (expected …{expected})",
        }
    return {"ok": True, "empty": False, "normalized": raw, "message": None}


def validate_iec(value: str | None) -> dict[str, Any]:
    raw = (value or "").strip().upper().replace(" ", "")
    if not raw:
        return {"ok": True, "empty": True, "normalized": "", "message": None}
    if not _IEC_RE.match(raw):
        return {
            "ok": False,
            "empty": False,
            "normalized": raw,
            "message": "IEC must be 10 alphanumeric characters",
        }
    return {"ok": True, "empty": False, "normalized": raw, "message": None}


def strict_validation_enabled(db: Session) -> bool:
    row = db.get(UiSettings, _tid())
    return bool(getattr(row, "strict_compliance_validation", False)) if row else False


@lru_cache(maxsize=1)
def _load_hs_codes() -> list[dict[str, str]]:
    try:
        data = json.loads(_HS_PATH.read_text(encoding="utf-8"))
        return [{"code": str(r["code"]), "description": str(r["description"])} for r in data]
    except Exception:
        _log.exception("Failed to load HS sample data from %s", _HS_PATH)
        return []


def search_hs_codes(q: str | None, *, limit: int = 20) -> list[dict[str, str]]:
    query = (q or "").strip().lower()
    rows = _load_hs_codes()
    if not query:
        return rows[:limit]
    out: list[dict[str, str]] = []
    for row in rows:
        hay = f"{row['code']} {row['description']}".lower()
        if query in hay or row["code"].replace(".", "").startswith(query.replace(".", "")):
            out.append(row)
            if len(out) >= limit:
                break
    return out


# direction × mode → docs
_DOC_MATRIX: dict[tuple[str, str], list[dict[str, Any]]] = {}


def _matrix_key(direction: str, mode: str) -> tuple[str, str]:
    d = (direction or "import").lower()
    if d not in ("import", "export"):
        d = "import"
    m = (mode or "sea").lower()
    if m not in ("air", "sea", "road", "multimodal"):
        m = "sea"
    return d, m


def _build_matrix() -> None:
    if _DOC_MATRIX:
        return
    base = [
        {"code": "commercial_invoice", "label": "Commercial invoice", "level": "required"},
        {"code": "packing_list", "label": "Packing list", "level": "required"},
    ]
    for direction in ("import", "export"):
        for mode, transport_doc in (
            ("air", ("awb", "Air waybill (AWB)", "required")),
            ("sea", ("bill_of_lading", "Bill of lading (BL)", "required")),
            ("road", ("cmr_eway", "CMR / e-way bill", "recommended")),
        ):
            docs = [dict(x) for x in base]
            code, label, level = transport_doc
            docs.append({"code": code, "label": label, "level": level})
            docs.append(
                {
                    "code": "certificate_of_origin",
                    "label": "Certificate of origin",
                    "level": "recommended" if direction == "import" else "required",
                }
            )
            docs.append({"code": "insurance", "label": "Insurance certificate", "level": "recommended"})
            docs.append({"code": "msds", "label": "MSDS (if DG)", "level": "conditional_dg"})
            if direction == "import":
                docs.append(
                    {"code": "bill_of_entry_support", "label": "BE supporting docs", "level": "recommended"}
                )
            else:
                docs.append(
                    {"code": "shipping_bill_support", "label": "SB supporting docs", "level": "recommended"}
                )
            _DOC_MATRIX[(direction, mode)] = docs

        # Multimodal: combined commercial checklist (not coerced to sea-only)
        multi = [dict(x) for x in base]
        multi.extend(
            [
                {"code": "bill_of_lading", "label": "Bill of lading / MTD (sea leg)", "level": "recommended"},
                {"code": "awb", "label": "Air waybill (air leg)", "level": "recommended"},
                {"code": "cmr_eway", "label": "CMR / e-way (road leg)", "level": "recommended"},
                {
                    "code": "certificate_of_origin",
                    "label": "Certificate of origin",
                    "level": "recommended" if direction == "import" else "required",
                },
                {"code": "insurance", "label": "Insurance certificate", "level": "recommended"},
                {"code": "msds", "label": "MSDS (if DG)", "level": "conditional_dg"},
            ]
        )
        if direction == "import":
            multi.append(
                {"code": "bill_of_entry_support", "label": "BE supporting docs", "level": "recommended"}
            )
        else:
            multi.append(
                {"code": "shipping_bill_support", "label": "SB supporting docs", "level": "recommended"}
            )
        _DOC_MATRIX[(direction, "multimodal")] = multi


def readiness_matrix(
    *,
    direction: str = "import",
    mode: str = "sea",
    dangerous_goods: bool = False,
) -> dict[str, Any]:
    _build_matrix()
    key = _matrix_key(direction, mode)
    docs = []
    for d in _DOC_MATRIX[key]:
        item = dict(d)
        if item["level"] == "conditional_dg":
            item["level"] = "required" if dangerous_goods else "optional"
            item["hint"] = "Required when cargo is classified as dangerous goods" if dangerous_goods else None
        docs.append(item)
    required = [d for d in docs if d["level"] == "required"]
    return {
        "direction": key[0],
        "mode": key[1],
        "dangerousGoods": dangerous_goods,
        "documents": docs,
        "requiredCount": len(required),
        "summary": f"{len(required)} required · {len(docs)} total for {key[0]}/{key[1]}",
    }


def dg_prompts(*, dangerous_goods: bool, un_number: str | None, imo_class: str | None) -> dict[str, Any]:
    if not dangerous_goods:
        return {"active": False, "warnings": [], "message": None}
    warnings: list[str] = []
    if not (un_number or "").strip():
        warnings.append("UN number is recommended when dangerous goods are declared")
    if not (imo_class or "").strip():
        warnings.append("IMO / IATA class is recommended when dangerous goods are declared")
    warnings.append("Attach MSDS before handoff to customs partner")
    return {
        "active": True,
        "warnings": warnings,
        "message": "Dangerous goods declared — complete UN number, class, and MSDS",
    }


def infer_direction_from_enquiry(enquiry: Enquiry) -> str:
    if enquiry.customs_clearance_destination and not enquiry.customs_clearance_origin:
        return "import"
    if enquiry.customs_clearance_origin and not enquiry.customs_clearance_destination:
        return "export"
    return "import"


def infer_mode_from_enquiry(enquiry: Enquiry) -> str:
    code = (enquiry.mode_type_code or "").lower()
    if "air" in code:
        return "air"
    if "road" in code or "truck" in code:
        return "road"
    return "sea"


def checklist_from_matrix(matrix: dict[str, Any]) -> list[dict[str, Any]]:
    return [
        {
            "code": d["code"],
            "label": d["label"],
            "attached": False,
            "level": d.get("level"),
        }
        for d in matrix.get("documents") or []
        if d.get("level") in ("required", "recommended", "optional")
    ]


def build_pack_context(db: Session, enquiry: Enquiry) -> dict[str, Any]:
    client = db.get(Client, enquiry.client_id) if enquiry.client_id else None
    direction = infer_direction_from_enquiry(enquiry)
    mode = infer_mode_from_enquiry(enquiry)
    matrix = readiness_matrix(
        direction=direction,
        mode=mode,
        dangerous_goods=bool(enquiry.dangerous_goods),
    )
    gst = validate_gstin(enquiry.gst_tax_id or (client.gst_tax_id if client else None))
    iec = validate_iec(getattr(client, "iec_code", None) if client else None)
    return {
        "enquiryId": enquiry.id,
        "enquiryNumber": enquiry.enquiry_id,
        "clientName": (client.client_name if client else None) or enquiry.customer_company_name,
        "gstTaxId": gst.get("normalized") or enquiry.gst_tax_id,
        "gstinOk": gst.get("ok"),
        "iecCode": iec.get("normalized") or (getattr(client, "iec_code", None) if client else None),
        "iecOk": iec.get("ok"),
        "hsCode": enquiry.hs_code,
        "commodity": enquiry.commodity_description,
        "incoterm": enquiry.incoterm_code,
        "mode": mode,
        "direction": direction,
        "origin": " / ".join(
            x for x in [enquiry.origin_city, enquiry.origin_country_code, enquiry.origin_port_code] if x
        ),
        "destination": " / ".join(
            x for x in [enquiry.dest_city, enquiry.dest_country_code, enquiry.dest_port_code] if x
        ),
        "grossWeightKg": float(enquiry.gross_weight_kg) if enquiry.gross_weight_kg is not None else None,
        "volumeCbm": float(enquiry.volume_cbm) if enquiry.volume_cbm is not None else None,
        "dangerousGoods": bool(enquiry.dangerous_goods),
        "unNumber": enquiry.un_number,
        "imoClass": enquiry.imo_class,
        "readiness": matrix,
        "dg": dg_prompts(
            dangerous_goods=bool(enquiry.dangerous_goods),
            un_number=enquiry.un_number,
            imo_class=enquiry.imo_class,
        ),
    }


def render_compliance_pack_html(ctx: dict[str, Any]) -> str:
    from app.services.pdf_html_engine import _e, _br

    docs_rows = "".join(
        f"<tr><td>{_e(d.get('code'))}</td><td>{_e(d.get('label'))}</td><td>{_e(d.get('level'))}</td></tr>"
        for d in (ctx.get("readiness") or {}).get("documents") or []
    )
    dg = ctx.get("dg") or {}
    dg_html = ""
    if dg.get("active"):
        dg_html = "<ul>" + "".join(f"<li>{_e(w)}</li>" for w in dg.get("warnings") or []) + "</ul>"

    return f"""<!DOCTYPE html>
<html><head><meta charset="utf-8"/>
<style>
  body {{ font-family: DejaVu Sans, sans-serif; font-size: 11pt; color: #111; }}
  h1 {{ font-size: 16pt; margin: 0 0 8pt; }}
  h2 {{ font-size: 12pt; margin: 16pt 0 6pt; border-bottom: 1px solid #ccc; }}
  table {{ width: 100%; border-collapse: collapse; margin-top: 6pt; }}
  td, th {{ border: 1px solid #ccc; padding: 4pt 6pt; text-align: left; vertical-align: top; }}
  th {{ background: #f3f4f6; }}
  .muted {{ color: #555; font-size: 9pt; }}
</style></head><body>
<h1>Compliance pack</h1>
<p class="muted">Helper summary for ops / CHA handoff — not an ICEGATE filing.</p>
<h2>Shipment</h2>
<table>
<tr><th>Enquiry</th><td>{_e(ctx.get("enquiryNumber") or ctx.get("enquiryId"))}</td></tr>
<tr><th>Client</th><td>{_e(ctx.get("clientName"))}</td></tr>
<tr><th>Direction / mode</th><td>{_e(ctx.get("direction"))} / {_e(ctx.get("mode"))}</td></tr>
<tr><th>Incoterm</th><td>{_e(ctx.get("incoterm"))}</td></tr>
<tr><th>Origin</th><td>{_e(ctx.get("origin"))}</td></tr>
<tr><th>Destination</th><td>{_e(ctx.get("destination"))}</td></tr>
</table>
<h2>Tax / trade IDs</h2>
<table>
<tr><th>GSTIN</th><td>{_e(ctx.get("gstTaxId"))} {"✓" if ctx.get("gstinOk") else ""}</td></tr>
<tr><th>IEC</th><td>{_e(ctx.get("iecCode"))} {"✓" if ctx.get("iecOk") else ""}</td></tr>
<tr><th>HS code</th><td>{_e(ctx.get("hsCode"))}</td></tr>
<tr><th>Commodity</th><td>{_br(ctx.get("commodity"))}</td></tr>
<tr><th>Gross weight (kg)</th><td>{_e(ctx.get("grossWeightKg"))}</td></tr>
<tr><th>Volume (CBM)</th><td>{_e(ctx.get("volumeCbm"))}</td></tr>
</table>
<h2>Dangerous goods</h2>
<p>DG: {_e("Yes" if ctx.get("dangerousGoods") else "No")} · UN: {_e(ctx.get("unNumber"))} · Class: {_e(ctx.get("imoClass"))}</p>
{dg_html}
<h2>Document readiness</h2>
<p class="muted">{_e((ctx.get("readiness") or {}).get("summary"))}</p>
<table><thead><tr><th>Code</th><th>Document</th><th>Level</th></tr></thead>
<tbody>{docs_rows}</tbody></table>
</body></html>"""


def compliance_pack_pdf_bytes(db: Session, enquiry: Enquiry) -> bytes:
    from app.services.pdf_html_engine import html_to_pdf

    ctx = build_pack_context(db, enquiry)
    return html_to_pdf(render_compliance_pack_html(ctx))
