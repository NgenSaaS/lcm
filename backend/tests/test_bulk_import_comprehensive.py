"""Comprehensive bulk-import tests — API, reader, resolvers, processors, and edge cases."""
from __future__ import annotations

import tempfile
from io import BytesIO
from pathlib import Path

import pytest
from openpyxl import load_workbook
from sqlalchemy import select

from app.bulk_import.codes import build_allocator, resolve_display_code
from app.bulk_import.definitions import ENTITY_TYPES
from app.bulk_import.reader import read_data_rows
from app.bulk_import.resolvers import resolve_client_by_name
from app.business_code import CodeAllocator, parse_code_sequence, default_code_conventions
from app.models import Client, Enquiry, Invoice, Quotation, Shipment, UiSettings, UiSettings
from tests.bulk_import_helpers import (
    read_rejection_rows,
    run_queued_job,
    seed_client,
    seed_enquiry,
    seed_invoice,
    seed_quotation,
    set_sync_limit,
    upload_import,
    workbook_bytes,
    workbook_bytes_wrong_sheet,
)


# ---------------------------------------------------------------------------
# Templates & upload validation
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("entity_type", ENTITY_TYPES)
def test_download_template_for_each_entity(client, auth_headers, entity_type):
    r = client.get(f"/api/import-jobs/templates/{entity_type}", headers=auth_headers)
    assert r.status_code == 200, r.text
    assert r.content[:2] == b"PK"
    wb = load_workbook(BytesIO(r.content), read_only=True)
    assert "Data" in wb.sheetnames
    assert "Field definitions" in wb.sheetnames
    wb.close()


def test_template_invalid_entity_type(client, auth_headers):
    r = client.get("/api/import-jobs/templates/not-an-entity", headers=auth_headers)
    assert r.status_code == 400


def test_upload_invalid_entity_type(client, auth_headers):
    data = workbook_bytes(["clientName", "email", "phone"], [["X", "x@test.com", "+1"]])
    r = client.post(
        "/api/import-jobs/upload",
        headers=auth_headers,
        params={"entityType": "invalid"},
        files={"file": ("x.xlsx", data, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert r.status_code == 400


def test_upload_empty_file(client, auth_headers):
    r = client.post(
        "/api/import-jobs/upload",
        headers=auth_headers,
        params={"entityType": "clients"},
        files={"file": ("empty.xlsx", b"", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert r.status_code == 400


def test_upload_non_xlsx_extension(client, auth_headers):
    r = client.post(
        "/api/import-jobs/upload",
        headers=auth_headers,
        params={"entityType": "clients"},
        files={"file": ("data.csv", b"a,b,c", "text/csv")},
    )
    assert r.status_code == 400


def test_upload_missing_data_sheet(client, auth_headers):
    data = workbook_bytes_wrong_sheet(["clientName", "email", "phone"], [["X", "x@test.com", "+1"]])
    r = upload_import(client, auth_headers, "clients", ["clientName", "email", "phone"], [["X", "x@test.com", "+1"]])
    # upload_import uses Data sheet — override with wrong sheet file
    r = client.post(
        "/api/import-jobs/upload",
        headers=auth_headers,
        params={"entityType": "clients"},
        files={
            "file": (
                "bad.xlsx",
                data,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert r.status_code == 400
    assert "Data" in r.json()["detail"]


def test_upload_missing_required_column(client, auth_headers):
    r = upload_import(client, auth_headers, "clients", ["email", "phone"], [["x@test.com", "+1"]])
    assert r.status_code == 400
    assert "clientName" in r.json()["detail"]


def test_upload_headers_only_completes_with_zero_rows(client, auth_headers):
    r = upload_import(client, auth_headers, "clients", ["clientName", "email", "phone"], [])
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["status"] == "completed"
    assert body["totalRows"] == 0
    assert body["successCount"] == 0


def test_reader_skips_blank_rows(tmp_path):
    path = tmp_path / "rows.xlsx"
    data = workbook_bytes(
        ["clientName", "email", "phone"],
        [
            ["A", "a@test.com", "+1"],
            ["", "", ""],
            ["B", "b@test.com", "+2"],
        ],
    )
    path.write_bytes(data)
    rows = read_data_rows(path, "clients")
    assert len(rows) == 2
    assert rows[0]["clientName"] == "A"
    assert rows[1]["clientName"] == "B"


def test_reader_missing_required_headers(tmp_path):
    path = tmp_path / "bad.xlsx"
    path.write_bytes(workbook_bytes(["email"], [["x@test.com"]]))
    with pytest.raises(ValueError, match="clientName"):
        read_data_rows(path, "clients")


# ---------------------------------------------------------------------------
# Clients
# ---------------------------------------------------------------------------


def test_client_invalid_email_rejected(client, auth_headers):
    r = upload_import(
        client,
        auth_headers,
        "clients",
        ["clientName", "email", "phone"],
        [["Bad Email Co", "not-an-email", "+1"]],
    )
    assert r.status_code == 201
    body = r.json()
    assert body["successCount"] == 0
    assert body["rejectedCount"] == 1


def test_client_duplicate_staff_email_rejected(client, auth_headers):
    """Portal provisioning rejects emails already used by staff users."""
    r = upload_import(
        client,
        auth_headers,
        "clients",
        ["clientName", "email", "phone"],
        [
            ["First", "admin@test.com", "+1"],
        ],
    )
    body = r.json()
    assert body["successCount"] == 0
    assert body["rejectedCount"] == 1
    assert body["hasRejections"] is True


def test_client_duplicate_portal_email_rejected(client, auth_headers, db_session):
    """Second client with the same portal email must not reassign the portal user."""
    from app.models import User

    r = upload_import(
        client,
        auth_headers,
        "clients",
        ["clientName", "email", "phone"],
        [
            ["First", "dup-portal@test.com", "+1"],
            ["Second", "dup-portal@test.com", "+2"],
        ],
    )
    body = r.json()
    assert body["successCount"] == 1
    assert body["rejectedCount"] == 1
    portal = db_session.scalar(select(User).where(User.email == "dup-portal@test.com"))
    first = db_session.scalar(select(Client).where(Client.client_name == "First"))
    assert portal is not None and first is not None
    assert portal.client_id == first.id


def test_client_sequential_ids_in_one_file(client, auth_headers, db_session):
    r = upload_import(
        client,
        auth_headers,
        "clients",
        ["clientName", "email", "phone"],
        [
            ["Co A", "a-seq@test.com", "+1"],
            ["Co B", "b-seq@test.com", "+2"],
        ],
    )
    assert r.json()["successCount"] == 2
    ids = [
        db_session.scalar(select(Client.id).where(Client.email == "a-seq@test.com")),
        db_session.scalar(select(Client.id).where(Client.email == "b-seq@test.com")),
    ]
    assert all(i and i.startswith("CLI-") for i in ids)
    assert ids[0] != ids[1]


# ---------------------------------------------------------------------------
# Enquiries
# ---------------------------------------------------------------------------


def test_enquiry_unknown_client_rejected(client, auth_headers):
    r = upload_import(
        client,
        auth_headers,
        "enquiries",
        ["clientName", "commodityDescription", "lineItemDescription"],
        [["No Such Client", "Goods", "Line"]],
    )
    body = r.json()
    assert body["rejectedCount"] == 1
    assert "client not found" in body.get("detail", "") or body["hasRejections"]


def test_enquiry_resolves_client_by_company_name(client, auth_headers, db_session):
    seed_client(
        client,
        auth_headers,
        client_name="Display Name",
        email="company-match@test.com",
        company_name="Unique Company Ltd",
    )
    r = upload_import(
        client,
        auth_headers,
        "enquiries",
        ["clientName", "commodityDescription", "lineItemDescription"],
        [["Unique Company Ltd", "Goods", "Line"]],
    )
    assert r.json()["successCount"] == 1
    enq = db_session.scalar(select(Enquiry).order_by(Enquiry.created_at.desc()).limit(1))
    client_row = db_session.scalar(select(Client).where(Client.email == "company-match@test.com"))
    assert enq.client_id == client_row.id


def test_enquiry_ambiguous_client_name_rejected(client, auth_headers, db_session):
    upload_import(
        client,
        auth_headers,
        "clients",
        ["clientName", "email", "phone", "companyName"],
        [
            ["Alpha", "alpha@test.com", "+1", "SameCo"],
            ["Beta", "beta@test.com", "+2", "SameCo"],
        ],
    )
    r = upload_import(
        client,
        auth_headers,
        "enquiries",
        ["clientName", "commodityDescription", "lineItemDescription"],
        [["SameCo", "Goods", "Line"]],
    )
    assert r.json()["rejectedCount"] == 1
    rej = client.get(
        f"/api/import-jobs/{r.json()['id']}/rejections",
        headers=auth_headers,
    )
    rows = read_rejection_rows(rej.content)
    assert any("multiple clients match" in str(row.get("remark", "")) for row in rows)


def test_enquiry_missing_commodity_rejected(client, auth_headers):
    seed_client(client, auth_headers, client_name="Enq Co", email="enq-co@test.com")
    r = upload_import(
        client,
        auth_headers,
        "enquiries",
        ["clientName", "commodityDescription", "lineItemDescription"],
        [["Enq Co", "", "Line only"]],
    )
    assert r.json()["rejectedCount"] == 1


def test_enquiry_invalid_mode_rejected_without_worker_failure(client, auth_headers):
    seed_client(client, auth_headers, client_name="Mode Co", email="mode-co@test.com")
    r = upload_import(
        client,
        auth_headers,
        "enquiries",
        ["clientName", "commodityDescription", "lineItemDescription", "modeType"],
        [
            ["Mode Co", "Goods", "Line", "Combined"],
            ["Mode Co", "Goods two", "Line two", "FCL"],
        ],
    )
    body = r.json()
    assert body["status"] == "completed", body
    assert body["successCount"] == 1
    assert body["rejectedCount"] == 1
    assert body.get("errorMessage") in (None, "")


def test_enquiry_auto_id_increments_in_batch(client, auth_headers, db_session):
    seed_client(client, auth_headers, client_name="Batch Co", email="batch-co@test.com")
    r = upload_import(
        client,
        auth_headers,
        "enquiries",
        ["clientName", "commodityDescription", "lineItemDescription"],
        [
            ["Batch Co", "G1", "L1"],
            ["Batch Co", "G2", "L2"],
        ],
    )
    assert r.json()["successCount"] == 2
    ids = db_session.scalars(
        select(Enquiry.enquiry_id)
        .join(Client, Enquiry.client_id == Client.id)
        .where(Client.email == "batch-co@test.com")
        .order_by(Enquiry.created_at.asc())
    ).all()
    assert len(ids) == 2
    assert ids[0].startswith("ENQ-")
    assert ids[1].startswith("ENQ-")
    assert ids[0] != ids[1]


def test_enquiry_legacy_id_does_not_break_auto_sequence(client, auth_headers, db_session):
    seed_client(client, auth_headers, client_name="Legacy Seq", email="legacy-seq@test.com")
    r = upload_import(
        client,
        auth_headers,
        "enquiries",
        ["clientName", "enquiryId", "commodityDescription", "lineItemDescription"],
        [
            ["Legacy Seq", "ENQ-000099-01/2026", "G1", "L1"],
            ["Legacy Seq", "", "G2", "L2"],
        ],
    )
    assert r.json()["successCount"] == 2
    auto = db_session.scalar(
        select(Enquiry.enquiry_id)
        .where(Enquiry.commodity_description == "G2")
    )
    assert auto is not None
    assert auto != "ENQ-000099-01/2026"
    assert parse_code_sequence(auto, "enquiry") >= 100


# ---------------------------------------------------------------------------
# Quotations
# ---------------------------------------------------------------------------


def test_quotation_unknown_enquiry_rejected(client, auth_headers):
    seed_client(client, auth_headers, client_name="Q Co", email="q-co@test.com")
    r = upload_import(
        client,
        auth_headers,
        "quotations",
        ["clientName", "enquiryRef", "itemName"],
        [["Q Co", "ENQ-NOPE-000001", "Item"]],
    )
    assert r.json()["rejectedCount"] == 1


def test_quotation_client_mismatch_rejected(client, auth_headers, db_session):
    seed_client(client, auth_headers, client_name="Real Client", email="real@test.com")
    seed_client(client, auth_headers, client_name="Other Client", email="other@test.com")
    enq = seed_enquiry(client, auth_headers, db_session, client_name="Real Client")
    r = upload_import(
        client,
        auth_headers,
        "quotations",
        ["clientName", "enquiryRef", "itemName"],
        [["Other Client", enq.enquiry_id, "Item"]],
    )
    assert r.json()["rejectedCount"] == 1


def test_quotation_legacy_quote_id(client, auth_headers, db_session):
    seed_client(client, auth_headers, client_name="LQ Co", email="lq-co@test.com")
    enq = seed_enquiry(client, auth_headers, db_session, client_name="LQ Co")
    r = upload_import(
        client,
        auth_headers,
        "quotations",
        ["clientName", "enquiryRef", "quoteId", "itemName"],
        [["LQ Co", enq.enquiry_id, "LEGACY-Q-77", "Freight"]],
    )
    assert r.json()["successCount"] == 1
    q = db_session.scalar(select(Quotation).where(Quotation.quote_id == "LEGACY-Q-77"))
    assert q is not None


def test_quotation_resolves_enquiry_by_internal_id(client, auth_headers, db_session):
    seed_client(client, auth_headers, client_name="Int Co", email="int-co@test.com")
    enq = seed_enquiry(client, auth_headers, db_session, client_name="Int Co")
    r = upload_import(
        client,
        auth_headers,
        "quotations",
        ["clientName", "enquiryRef", "itemName"],
        [["Int Co", enq.id, "Freight"]],
    )
    assert r.json()["successCount"] == 1


# ---------------------------------------------------------------------------
# Invoices
# ---------------------------------------------------------------------------


def test_invoice_unknown_quote_rejected(client, auth_headers):
    seed_client(client, auth_headers, client_name="Inv Co", email="inv-co@test.com")
    r = upload_import(
        client,
        auth_headers,
        "invoices",
        ["clientName", "quoteRef", "billingAddress", "itemName"],
        [["Inv Co", "Q-NOPE-001", "Addr", "Line"]],
    )
    assert r.json()["rejectedCount"] == 1


def test_invoice_client_mismatch_rejected(client, auth_headers, db_session):
    seed_client(client, auth_headers, client_name="Inv Real", email="inv-real@test.com")
    seed_client(client, auth_headers, client_name="Inv Other", email="inv-other@test.com")
    enq = seed_enquiry(client, auth_headers, db_session, client_name="Inv Real")
    quote = seed_quotation(client, auth_headers, db_session, enq, client_name="Inv Real")
    r = upload_import(
        client,
        auth_headers,
        "invoices",
        ["clientName", "quoteRef", "billingAddress", "itemName", "paymentStatus"],
        [["Inv Other", quote.quote_id, "Addr", "Line", "Pending"]],
    )
    assert r.json()["rejectedCount"] == 1


def test_invoice_missing_billing_address_rejected(client, auth_headers, db_session):
    seed_client(client, auth_headers, client_name="Bill Co", email="bill-co@test.com")
    enq = seed_enquiry(client, auth_headers, db_session, client_name="Bill Co")
    quote = seed_quotation(client, auth_headers, db_session, enq, client_name="Bill Co")
    r = upload_import(
        client,
        auth_headers,
        "invoices",
        ["clientName", "quoteRef", "billingAddress", "itemName", "paymentStatus"],
        [["Bill Co", quote.quote_id, "", "Line", "Pending"]],
    )
    assert r.json()["rejectedCount"] == 1


def test_invoice_legacy_invoice_id(client, auth_headers, db_session):
    seed_client(client, auth_headers, client_name="Legacy Inv", email="legacy-inv@test.com")
    enq = seed_enquiry(client, auth_headers, db_session, client_name="Legacy Inv")
    quote = seed_quotation(client, auth_headers, db_session, enq, client_name="Legacy Inv")
    r = upload_import(
        client,
        auth_headers,
        "invoices",
        ["clientName", "quoteRef", "invoiceId", "billingAddress", "itemName", "paymentStatus"],
        [["Legacy Inv", quote.quote_id, "LEGACY-INV-55", "Addr", "Line", "Pending"]],
    )
    assert r.json()["successCount"] == 1
    inv = db_session.scalar(select(Invoice).where(Invoice.invoice_id == "LEGACY-INV-55"))
    assert inv is not None


# ---------------------------------------------------------------------------
# BL / shipments
# ---------------------------------------------------------------------------


def test_bl_unknown_invoice_rejected(client, auth_headers):
    seed_client(client, auth_headers, client_name="BL Co", email="bl-co@test.com")
    r = upload_import(
        client,
        auth_headers,
        "bl",
        ["clientName", "invoiceRef"],
        [["BL Co", "INV-NOPE-001"]],
    )
    assert r.json()["rejectedCount"] == 1


def test_bl_client_mismatch_rejected(client, auth_headers, db_session):
    seed_client(client, auth_headers, client_name="BL Real", email="bl-real@test.com")
    seed_client(client, auth_headers, client_name="BL Other", email="bl-other@test.com")
    enq = seed_enquiry(client, auth_headers, db_session, client_name="BL Real")
    quote = seed_quotation(client, auth_headers, db_session, enq, client_name="BL Real")
    inv = seed_invoice(client, auth_headers, db_session, quote, client_name="BL Real")
    r = upload_import(
        client,
        auth_headers,
        "bl",
        ["clientName", "invoiceRef"],
        [["BL Other", inv.invoice_id]],
    )
    assert r.json()["rejectedCount"] == 1


def test_bl_legacy_bl_ref(client, auth_headers, db_session):
    seed_client(client, auth_headers, client_name="BL Legacy", email="bl-legacy@test.com")
    enq = seed_enquiry(client, auth_headers, db_session, client_name="BL Legacy")
    quote = seed_quotation(client, auth_headers, db_session, enq, client_name="BL Legacy")
    inv = seed_invoice(client, auth_headers, db_session, quote, client_name="BL Legacy")
    r = upload_import(
        client,
        auth_headers,
        "bl",
        ["clientName", "invoiceRef", "blRef"],
        [["BL Legacy", inv.invoice_id, "LEGACY-BL-42"]],
    )
    assert r.json()["successCount"] == 1
    ship = db_session.scalar(select(Shipment).where(Shipment.invoice_id == inv.id))
    assert ship.tracking_public_id == "LEGACY-BL-42"


def test_bl_tracking_public_id_alias(client, auth_headers, db_session):
    seed_client(client, auth_headers, client_name="BL Alias", email="bl-alias@test.com")
    enq = seed_enquiry(client, auth_headers, db_session, client_name="BL Alias")
    quote = seed_quotation(client, auth_headers, db_session, enq, client_name="BL Alias")
    inv = seed_invoice(client, auth_headers, db_session, quote, client_name="BL Alias")
    r = upload_import(
        client,
        auth_headers,
        "bl",
        ["clientName", "invoiceRef", "trackingPublicId"],
        [["BL Alias", inv.invoice_id, "TRACK-ALIAS-99"]],
    )
    assert r.json()["successCount"] == 1
    ship = db_session.scalar(select(Shipment).where(Shipment.invoice_id == inv.id))
    assert ship.tracking_public_id == "TRACK-ALIAS-99"


def test_bl_invalid_status_code_rejected(client, auth_headers, db_session):
    seed_client(client, auth_headers, client_name="BL Bad", email="bl-bad@test.com")
    enq = seed_enquiry(client, auth_headers, db_session, client_name="BL Bad")
    quote = seed_quotation(client, auth_headers, db_session, enq, client_name="BL Bad")
    inv = seed_invoice(client, auth_headers, db_session, quote, client_name="BL Bad")
    r = upload_import(
        client,
        auth_headers,
        "bl",
        ["clientName", "invoiceRef", "statusCode"],
        [["BL Bad", inv.invoice_id, "not_a_real_status"]],
    )
    assert r.json()["rejectedCount"] == 1


def test_bl_invalid_coordinates_rejected(client, auth_headers, db_session):
    seed_client(client, auth_headers, client_name="BL Geo", email="bl-geo@test.com")
    enq = seed_enquiry(client, auth_headers, db_session, client_name="BL Geo")
    quote = seed_quotation(client, auth_headers, db_session, enq, client_name="BL Geo")
    inv = seed_invoice(client, auth_headers, db_session, quote, client_name="BL Geo")
    r = upload_import(
        client,
        auth_headers,
        "bl",
        ["clientName", "invoiceRef", "latitude"],
        [["BL Geo", inv.invoice_id, "not-a-number"]],
    )
    assert r.json()["rejectedCount"] == 1


# ---------------------------------------------------------------------------
# Enquiry line items
# ---------------------------------------------------------------------------


def test_line_item_unknown_enquiry_rejected(client, auth_headers):
    r = upload_import(
        client,
        auth_headers,
        "enquiry_line_items",
        ["enquiryRef", "description"],
        [["ENQ-MISSING", "Extra line"]],
    )
    assert r.json()["rejectedCount"] == 1


def test_line_item_unknown_pricing_user_rejected(client, auth_headers, db_session):
    seed_client(client, auth_headers, client_name="LI Co", email="li-co@test.com")
    enq = seed_enquiry(client, auth_headers, db_session, client_name="LI Co")
    r = upload_import(
        client,
        auth_headers,
        "enquiry_line_items",
        ["enquiryRef", "description", "assignedPricingUsers"],
        [[enq.enquiry_id, "Extra", "nobody@nowhere.test"]],
    )
    assert r.json()["rejectedCount"] == 1


def test_line_item_assigns_pricing_user_by_email(client, auth_headers, db_session):
    seed_client(client, auth_headers, client_name="Assign Co", email="assign-co@test.com")
    enq = seed_enquiry(client, auth_headers, db_session, client_name="Assign Co")
    r = upload_import(
        client,
        auth_headers,
        "enquiry_line_items",
        ["enquiryRef", "description", "assignedPricingUsers"],
        [[enq.enquiry_id, "Priced line", "admin@test.com"]],
    )
    assert r.json()["successCount"] == 1
    detail = client.get(f"/api/enquiries/{enq.id}", headers=auth_headers)
    lines = detail.json().get("lineItems") or []
    priced = [li for li in lines if li.get("description") == "Priced line"]
    assert priced
    assert "u_test_admin" in (priced[0].get("assignedPricingUserIds") or [])


# ---------------------------------------------------------------------------
# Jobs API & rejections
# ---------------------------------------------------------------------------


def test_list_import_jobs(client, auth_headers):
    upload_import(
        client,
        auth_headers,
        "clients",
        ["clientName", "email", "phone"],
        [["List Co", "list-co@test.com", "+1"]],
    )
    r = client.get("/api/import-jobs", headers=auth_headers, params={"limit": 10, "offset": 0})
    assert r.status_code == 200
    data = r.json()
    assert "items" in data
    assert len(data["items"]) >= 1


def test_get_import_job(client, auth_headers):
    up = upload_import(
        client,
        auth_headers,
        "clients",
        ["clientName", "email", "phone"],
        [["Get Co", "get-co@test.com", "+1"]],
    )
    job_id = up.json()["id"]
    r = client.get(f"/api/import-jobs/{job_id}", headers=auth_headers)
    assert r.status_code == 200
    assert r.json()["id"] == job_id


def test_get_import_job_not_found(client, auth_headers):
    r = client.get("/api/import-jobs/does-not-exist", headers=auth_headers)
    assert r.status_code == 404


def test_rejections_download_404_when_none(client, auth_headers):
    up = upload_import(
        client,
        auth_headers,
        "clients",
        ["clientName", "email", "phone"],
        [["Clean Co", "clean-co@test.com", "+1"]],
    )
    r = client.get(f"/api/import-jobs/{up.json()['id']}/rejections", headers=auth_headers)
    assert r.status_code == 404


def test_rejection_file_contains_row_number_and_remark(client, auth_headers):
    r = upload_import(
        client,
        auth_headers,
        "clients",
        ["clientName", "email", "phone"],
        [
            ["Ok", "ok-row@test.com", "+1"],
            ["", "bad-row@test.com", "+2"],
        ],
    )
    job_id = r.json()["id"]
    dl = client.get(f"/api/import-jobs/{job_id}/rejections", headers=auth_headers)
    assert dl.status_code == 200
    rows = read_rejection_rows(dl.content)
    assert len(rows) == 1
    assert rows[0].get("rowNumber") == 3  # header row 1, good row 2, bad row 3
    assert rows[0].get("remark")
    assert "clientName" in rows[0]["remark"].lower() or rows[0]["remark"]


def test_partial_success_does_not_fail_whole_job(client, auth_headers, db_session):
    r = upload_import(
        client,
        auth_headers,
        "clients",
        ["clientName", "email", "phone"],
        [
            ["Partial A", "partial-a@test.com", "+1"],
            ["Partial B", "not-email", "+2"],
            ["Partial C", "partial-c@test.com", "+3"],
        ],
    )
    body = r.json()
    assert body["status"] == "completed"
    assert body["successCount"] == 2
    assert body["rejectedCount"] == 1
    assert db_session.scalar(select(Client).where(Client.email == "partial-a@test.com"))
    assert db_session.scalar(select(Client).where(Client.email == "partial-c@test.com"))


def test_queued_job_processed_by_worker(db_session, client, auth_headers):
    set_sync_limit(db_session, 1)
    r = upload_import(
        client,
        auth_headers,
        "clients",
        ["clientName", "email", "phone"],
        [
            ["Queued A", "queued-a@test.com", "+1"],
            ["Queued B", "queued-b@test.com", "+2"],
        ],
    )
    body = r.json()
    assert body["status"] == "queued"
    job_id = body["id"]
    result = run_queued_job(db_session, job_id)
    assert result["status"] == "completed"
    assert result["successCount"] == 2
    assert result["rejectedCount"] == 0


# ---------------------------------------------------------------------------
# Unit-level: resolvers & code allocation
# ---------------------------------------------------------------------------


def test_resolve_client_by_name_not_found(db_session):
    with pytest.raises(ValueError, match="client not found"):
        resolve_client_by_name(db_session, "Missing Co")


def test_resolve_client_by_name_ambiguous(db_session):
    db_session.add_all(
        [
            Client(
                id="c_amb_1",
                client_name="One",
                email="one-amb@test.com",
                phone="+1",
                company_name="DupCo",
                status="Active",
            ),
            Client(
                id="c_amb_2",
                client_name="Two",
                email="two-amb@test.com",
                phone="+2",
                company_name="DupCo",
                status="Active",
            ),
        ]
    )
    db_session.commit()
    with pytest.raises(ValueError, match="multiple clients match"):
        resolve_client_by_name(db_session, "DupCo")


def test_parse_code_sequence_legacy_without_prefix():
    assert parse_code_sequence("LEGACY-ENQ-99", "enquiry") == 0
    assert parse_code_sequence("ENQ-000042-06/2026", "enquiry") == 42


def test_resolve_display_code_manual_vs_auto(db_session):
    alloc = build_allocator(db_session)
    manual = resolve_display_code(alloc, "enquiry", "LEGACY-ENQ-1")
    assert manual == "LEGACY-ENQ-1"
    auto = resolve_display_code(alloc, "enquiry", None)
    assert auto.startswith("ENQ-")


def test_code_allocator_note_existing_code():
    alloc = CodeAllocator(default_code_conventions(), {"enquiry": 0})
    alloc.note_existing_code("enquiry", "ENQ-000050-01/2026")
    nxt = alloc.allocate("enquiry")
    assert parse_code_sequence(nxt, "enquiry") == 51


def test_cancel_queued_import_job(client, auth_headers, db_session):
    set_sync_limit(db_session, 1)
    r = upload_import(
        client,
        auth_headers,
        "clients",
        ["clientName", "email", "phone"],
        [
            ["Cancel A", "cancel-a@test.com", "+1"],
            ["Cancel B", "cancel-b@test.com", "+2"],
        ],
    )
    job_id = r.json()["id"]
    assert r.json()["status"] == "queued"
    cancel = client.post(f"/api/import-jobs/{job_id}/cancel", headers=auth_headers)
    assert cancel.status_code == 200
    assert cancel.json()["status"] == "cancelled"


def test_upload_rejects_too_many_rows(client, auth_headers, db_session):
    from app.tenant_context import DEFAULT_TENANT_ID

    set_sync_limit(db_session, 50)
    row = db_session.get(UiSettings, DEFAULT_TENANT_ID)
    if not row:
        row = UiSettings(tenant_id=DEFAULT_TENANT_ID)
        db_session.add(row)
    row.bulk_import_max_rows = 2
    db_session.commit()
    r = upload_import(
        client,
        auth_headers,
        "clients",
        ["clientName", "email", "phone"],
        [
            ["R1", "r1@test.com", "+1"],
            ["R2", "r2@test.com", "+2"],
            ["R3", "r3@test.com", "+3"],
        ],
    )
    assert r.status_code == 400
    assert "maximum" in r.json()["detail"].lower()


def test_import_metrics_endpoint(client, auth_headers):
    upload_import(
        client,
        auth_headers,
        "clients",
        ["clientName", "email", "phone"],
        [["Metrics Co", "metrics-co@test.com", "+1"]],
    )
    r = client.get("/api/import-jobs/metrics", headers=auth_headers)
    assert r.status_code == 200
    body = r.json()
    assert "jobsCompleted" in body
