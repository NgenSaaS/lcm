"""TallyPrime adapter — XML export foundation; live gateway agent later."""
from __future__ import annotations

import xml.etree.ElementTree as ET
from typing import Any
from xml.dom import minidom

from app.services.accounting_providers.base import SyncResult


REQUIRED_TALLY_MAPPING_KEYS = ("salesAccount",)


def validate_tally_mappings(mappings: dict | None) -> None:
    """Require ledger keys needed for CA import without re-keying amounts."""
    m = mappings or {}
    missing = [k for k in REQUIRED_TALLY_MAPPING_KEYS if not str(m.get(k) or "").strip()]
    if missing:
        raise ValueError(f"TallyPrime mappings require: {', '.join(missing)}")


class TallyPrimeAdapter:
    """
    Foundation: builds Tally XML sales vouchers for manual import / agent handoff.
    Live XML gateway push is Phase 3B (Windows sync agent).
    """

    provider = "tally_prime"

    def __init__(self, *, mappings: dict | None):
        self.mappings = mappings or {}

    def healthcheck(self) -> dict[str, Any]:
        try:
            validate_tally_mappings(self.mappings)
            detail = "XML export ready; live gateway requires Tally Sync Agent"
            ok = True
        except ValueError as exc:
            detail = str(exc)
            ok = False
        return {
            "ok": ok,
            "provider": self.provider,
            "detail": detail,
            "templateVersion": "prime_v1",
        }

    def upsert_customer(self, payload: dict[str, Any], *, remote_id: str | None) -> SyncResult:
        name = str(payload.get("companyName") or payload.get("clientName") or payload.get("id") or "Party")
        rid = remote_id or f"tally_party_{payload.get('id')}"
        return SyncResult(remote_id=rid, meta={"partyName": name, "mode": "xml_export"})

    def upsert_invoice(self, payload: dict[str, Any], *, remote_id: str | None) -> SyncResult:
        xml = build_sales_voucher_xml(payload, mappings=self.mappings)
        local = str(payload.get("id") or payload.get("invoiceId") or "inv")
        rid = remote_id or f"tally_voucher_{local}"
        return SyncResult(remote_id=rid, meta={"xml": xml, "mode": "xml_export"})

    def record_payment(self, payload: dict[str, Any], *, remote_id: str | None) -> SyncResult:
        local = str(payload.get("id") or payload.get("invoiceId") or "pay")
        rid = remote_id or f"tally_receipt_{local}"
        return SyncResult(remote_id=rid, meta={"mode": "xml_export", "note": "Receipt voucher XML TBD"})


def build_sales_voucher_xml(
    payload: dict[str, Any],
    *,
    mappings: dict | None = None,
    template_version: str = "prime_v1",
) -> str:
    """TallyPrime sales voucher XML (versioned template id in comment)."""
    mappings = mappings or {}
    sales_ledger = mappings.get("salesAccount") or "Sales"
    if template_version not in ("prime_v1", "prime_v1_sales"):
        template_version = "prime_v1"
    party = str(
        payload.get("clientName")
        or payload.get("companyName")
        or payload.get("client")
        or "Customer"
    )
    inv_no = str(payload.get("invoiceId") or payload.get("id") or "")
    date = str(payload.get("date") or "")[:10].replace("-", "")
    amount = float(payload.get("totalAmount") or payload.get("amount") or 0)
    currency = str(payload.get("currency") or "INR")

    envelope = ET.Element("ENVELOPE")
    # Template marker for support matrix / CA packs
    envelope.append(ET.Comment(f" LCM TallyPrime template={template_version} "))
    header = ET.SubElement(envelope, "HEADER")
    ET.SubElement(header, "TALLYREQUEST").text = "Import Data"
    body = ET.SubElement(envelope, "BODY")
    importdata = ET.SubElement(body, "IMPORTDATA")
    reqdesc = ET.SubElement(importdata, "REQUESTDESC")
    ET.SubElement(reqdesc, "REPORTNAME").text = "Vouchers"
    reqdata = ET.SubElement(importdata, "REQUESTDATA")
    tallymsg = ET.SubElement(reqdata, "TALLYMESSAGE", {"xmlns:UDF": "TallyUDF"})
    voucher = ET.SubElement(tallymsg, "VOUCHER", {"VCHTYPE": "Sales", "ACTION": "Create"})
    if date:
        ET.SubElement(voucher, "DATE").text = date
    ET.SubElement(voucher, "VOUCHERTYPENAME").text = "Sales"
    ET.SubElement(voucher, "VOUCHERNUMBER").text = inv_no
    ET.SubElement(voucher, "PARTYLEDGERNAME").text = party
    ET.SubElement(voucher, "PERSISTEDVIEW").text = "Invoice Voucher View"
    entry = ET.SubElement(voucher, "ALLLEDGERENTRIES.LIST")
    ET.SubElement(entry, "LEDGERNAME").text = party
    ET.SubElement(entry, "ISDEEMEDPOSITIVE").text = "Yes"
    ET.SubElement(entry, "AMOUNT").text = f"-{amount:.2f}"
    entry2 = ET.SubElement(voucher, "ALLLEDGERENTRIES.LIST")
    ET.SubElement(entry2, "LEDGERNAME").text = sales_ledger
    ET.SubElement(entry2, "ISDEEMEDPOSITIVE").text = "No"
    ET.SubElement(entry2, "AMOUNT").text = f"{amount:.2f}"
    ET.SubElement(voucher, "NARRATION").text = f"LCM invoice {inv_no} {currency}"

    rough = ET.tostring(envelope, encoding="unicode")
    return minidom.parseString(rough).toprettyxml(indent="  ")
