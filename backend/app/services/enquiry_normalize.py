"""Normalize enquiry writes to match optimized create/edit form rules."""
from __future__ import annotations

from typing import Any
from uuid import uuid4

from app.schemas.enquiry import EnquiryWrite


def route_banner_label(port_code: str | None, city: str | None) -> str:
    port = (port_code or "").strip()
    c = (city or "").strip()
    if port and c:
        return f"{port} / {c}"
    return port or c or ""


def sync_sea_load_type(
    service_type: str | None, mode_type: str | None, sea_load_type: str | None
) -> str | None:
    svc = (service_type or "").strip().lower()
    if svc not in ("sea", "multimodal"):
        return sea_load_type
    mt = (mode_type or "").strip()
    if mt == "LCL":
        return "LCL"
    if mt == "Break-bulk":
        return "Break-bulk"
    if mt == "FCL":
        return "FCL"
    return sea_load_type


def _cargo_qty(raw: Any) -> int:
    if raw is None or raw == "":
        return 1
    try:
        return max(1, int(float(raw)))
    except (TypeError, ValueError):
        return 1


def pricing_lines_from_form(
    cargo_lines: list[dict[str, Any]] | None,
    additional_service_tags: list[str] | None,
    existing_line_items: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """Build pricing line dicts from cargo lines + additional service tags."""
    specs: list[dict[str, Any]] = []
    for c in cargo_lines or []:
        desc = str(c.get("description") or "").strip()
        if not desc:
            continue
        cargo_id = str(c.get("id") or uuid4())
        specs.append(
            {
                "sourceKey": f"cargo:{cargo_id}",
                "sourceType": "cargo",
                "description": desc,
                "quantity": _cargo_qty(c.get("quantity")),
            }
        )
    for tag in additional_service_tags or []:
        label = str(tag or "").strip()
        if not label:
            continue
        specs.append(
            {
                "sourceKey": f"service:{label}",
                "sourceType": "service",
                "description": label,
                "quantity": 1,
            }
        )

    keyed: dict[str, dict[str, Any]] = {}
    manual: list[dict[str, Any]] = []
    for li in existing_line_items or []:
        key = str(li.get("sourceKey") or "").strip()
        if key:
            keyed[key] = li
        elif str(li.get("description") or "").strip():
            manual.append(li)

    synced: list[dict[str, Any]] = []
    for spec in specs:
        prev = keyed.get(spec["sourceKey"], {})
        qty = spec["quantity"] if spec["sourceType"] == "cargo" else _cargo_qty(prev.get("quantity") or spec["quantity"])
        synced.append(
            {
                "id": prev.get("id") or str(uuid4()),
                "description": str(prev.get("description") or spec["description"]).strip() or spec["description"],
                "quantity": qty,
                "assignedPricingUserIds": list(prev.get("assignedPricingUserIds") or []),
            }
        )

    if not synced and not manual:
        return [{"id": str(uuid4()), "description": "Line item", "quantity": 1, "assignedPricingUserIds": []}]
    return [*synced, *manual]


def normalize_enquiry_dict(data: dict[str, Any]) -> dict[str, Any]:
    """Normalize camelCase enquiry payload dict (demo seed / imports)."""
    out = dict(data)
    service = str(out.get("serviceType") or "").lower()
    mode = out.get("modeType")

    if not str(out.get("routePolText") or "").strip():
        derived = route_banner_label(out.get("originPortCode"), out.get("originCity"))
        if derived:
            out["routePolText"] = derived
    if not str(out.get("routePodText") or "").strip():
        derived = route_banner_label(out.get("destPortCode"), out.get("destCity"))
        if derived:
            out["routePodText"] = derived

    tb = out.get("targetBudget")
    dv = out.get("declaredValueUsd")
    if (tb is None or tb == "") and dv not in (None, ""):
        out["targetBudget"] = dv
    out["declaredValueUsd"] = None

    sea_load = sync_sea_load_type(service, str(mode) if mode is not None else None, out.get("seaLoadType"))
    if sea_load:
        out["seaLoadType"] = sea_load

    if not str(out.get("status") or "").strip():
        out["status"] = "New"

    if service == "air" and not str(out.get("airIataCode") or "").strip():
        port = str(out.get("originPortCode") or "").strip()
        if port:
            out["airIataCode"] = port

    existing = out.get("lineItems") or []
    has_lines = any(str(li.get("description") or "").strip() for li in existing)
    if not has_lines:
        out["lineItems"] = pricing_lines_from_form(
            out.get("cargoLines"),
            out.get("additionalServiceTags"),
            existing,
        )
    else:
        existing_descs = {str(li.get("description") or "").strip().lower() for li in existing}
        default_assignees = list(out.get("assignedPricingUserIds") or [])
        for tag in out.get("additionalServiceTags") or []:
            t = str(tag).strip()
            if t and t.lower() not in existing_descs:
                existing.append(
                    {
                        "id": str(uuid4()),
                        "description": t,
                        "quantity": 1,
                        "assignedPricingUserIds": default_assignees[:1],
                    }
                )
        out["lineItems"] = existing
    return out


def normalize_enquiry_write(p: EnquiryWrite) -> EnquiryWrite:
    """Apply the same rules to API write schemas before persistence."""
    updates: dict[str, Any] = {}

    if not (p.route_pol_text or "").strip():
        derived = route_banner_label(p.origin_port_code, p.origin_city)
        if derived:
            updates["route_pol_text"] = derived
    if not (p.route_pod_text or "").strip():
        derived = route_banner_label(p.dest_port_code, p.dest_city)
        if derived:
            updates["route_pod_text"] = derived

    if p.target_budget is None and p.declared_value_usd is not None:
        updates["target_budget"] = p.declared_value_usd
    updates["declared_value_usd"] = None

    sea_load = sync_sea_load_type(p.service_type, p.mode_type, p.sea_load_type)
    if sea_load:
        updates["sea_load_type"] = sea_load

    if not (p.status or "").strip():
        updates["status"] = "New"

    if (p.service_type or "").lower() == "air" and not (p.air_iata_code or "").strip():
        port = (p.origin_port_code or "").strip()
        if port:
            updates["air_iata_code"] = port

    if not updates:
        return p
    return p.model_copy(update=updates)
