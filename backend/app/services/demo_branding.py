"""India FF printable branding defaults for demo / provisioned tenants."""
from __future__ import annotations

from app.demo_image_urls import dicebear_company_logo

# Checksum-valid GSTINs (compliance_toolkit.validate_gstin).
# Distinct state codes so IGST vs CGST+SGST can be demonstrated across tenants.
_DEMO_BRANDING: dict[str, dict[str, str]] = {
    "alpha": {
        "legal_name": "Alpha Freight Demo Pvt Ltd",
        "address": "12 Andheri Kurla Road, Mumbai, Maharashtra 400059",
        "gstin": "27AAAAA0000A1Z2",  # MH
        "bank": "HDFC Bank\nA/c 50200011223344\nIFSC: HDFC0001234\nBranch: Andheri East",
    },
    "bravo": {
        "legal_name": "Bravo Logistics Demo Pvt Ltd",
        "address": "88 MG Road, Bengaluru, Karnataka 560001",
        "gstin": "29AAAAA0000A1ZY",  # KA
        "bank": "ICICI Bank\nA/c 000201234567\nIFSC: ICIC0000002\nBranch: MG Road",
    },
    "charlie": {
        "legal_name": "Charlie Shipping Demo Pvt Ltd",
        "address": "3 Connaught Place, New Delhi 110001",
        "gstin": "07AAAAA0000A1Z4",  # DL
        "bank": "State Bank of India\nA/c 30123456789\nIFSC: SBIN0000691\nBranch: Connaught Place",
    },
    "default": {
        "legal_name": "Platform Management Logistics Pvt Ltd",
        "address": "1 Corporate Park, Pune, Maharashtra 411001",
        "gstin": "27AAAAA0000A1Z2",
        "bank": "Axis Bank\nA/c 912010012345678\nIFSC: UTIB0000001\nBranch: Pune Camp",
    },
}


def build_document_header(
    *,
    legal_name: str,
    address: str,
    gstin: str,
    bank: str,
) -> str:
    return (
        f"{legal_name}\n"
        f"{address}\n"
        f"GSTIN: {gstin}\n"
        f"BANK:\n"
        f"{bank}"
    ).strip()


def demo_branding_for_slug(slug: str | None, *, fallback_name: str | None = None) -> dict[str, str]:
    """Return applicationName, documentHeader, companyLogoUrl for a tenant slug."""
    key = (slug or "default").strip().lower() or "default"
    meta = _DEMO_BRANDING.get(key)
    if not meta:
        name = (fallback_name or key.replace("-", " ").title()).strip() or "Logistics CRM"
        meta = {
            "legal_name": name,
            "address": "Registered office — configure in Settings → Branding",
            "gstin": "27AAAAA0000A1Z2",
            "bank": "HDFC Bank\nA/c 000000000000\nIFSC: HDFC0000001",
        }
    header = build_document_header(
        legal_name=meta["legal_name"],
        address=meta["address"],
        gstin=meta["gstin"],
        bank=meta["bank"],
    )
    return {
        "applicationName": meta["legal_name"],
        "documentHeader": header,
        "companyLogoUrl": dicebear_company_logo(meta["legal_name"]),
        "gstin": meta["gstin"],
    }
