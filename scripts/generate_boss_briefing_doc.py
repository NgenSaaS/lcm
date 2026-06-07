#!/usr/bin/env python3
"""Generate boss briefing Word document."""
from pathlib import Path

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Inches, Pt

OUT = Path(__file__).resolve().parents[1] / "docs" / "Logistics-CRM-Boss-Briefing.doc"


def add_heading(doc, text, level=1):
    doc.add_heading(text, level=level)


def add_bullets(doc, items):
    for item in items:
        doc.add_paragraph(item, style="List Bullet")


def add_table(doc, headers, rows):
    table = doc.add_table(rows=1 + len(rows), cols=len(headers))
    table.style = "Table Grid"
    hdr = table.rows[0].cells
    for i, h in enumerate(headers):
        hdr[i].text = h
    for ri, row in enumerate(rows):
        cells = table.rows[ri + 1].cells
        for ci, val in enumerate(row):
            cells[ci].text = val
    doc.add_paragraph()


def main():
    doc = Document()
    title = doc.add_heading("Logistics CRM — Briefing for Management", 0)
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER

    p = doc.add_paragraph()
    p.add_run("Audience: ").bold = True
    p.add_run("Boss / Management")
    p = doc.add_paragraph()
    p.add_run("Purpose: ").bold = True
    p.add_run("What the system does, why it helps the team, and how to view reports")
    p = doc.add_paragraph()
    p.add_run("Login: ").bold = True
    p.add_run("Use the CRM website URL and your management account (e.g. boss@yourcompany.com)")

    add_heading(doc, "What is this application?", 1)
    doc.add_paragraph(
        "It is a Logistics CRM — one place for your freight business to manage clients, "
        "enquiries, quotations, invoices, shipments, and reports. Sales, pricing, and admin "
        "staff work in the same system. Customers can log in separately to see only their own "
        "enquiries, quotes, invoices, and shipment status."
    )

    add_heading(doc, "Main features", 1)
    add_table(
        doc,
        ["Area", "What it does"],
        [
            ("Clients", "Store customer companies, contacts, and addresses in one record"),
            ("Enquiries", "Capture new business requests (routes, cargo, service type)"),
            ("Pricing", "Pricing team fills in rates and costs on assigned enquiries"),
            ("Quotations", "Turn enquiries into formal quotes; email to clients; track accept/reject"),
            ("Invoices", "Bill customers; download invoice and Bill of Lading (BL) PDFs"),
            ("Shipments", "Track shipment status so staff and clients see progress"),
            ("Email (Brevo)", "Send quotes, invoices, and reports from templates"),
            ("Client portal", "Customers sign in and view only their own data"),
            ("Reports", "Management dashboards: sales, pipeline, money owed, team performance"),
            ("Users & roles", "Admin controls who sees what (sales, pricing, management, clients)"),
        ],
    )

    add_heading(doc, "Advantages for the business", 1)
    add_bullets(
        doc,
        [
            "Single source of truth — every enquiry, quote, and invoice is linked in one system.",
            "Faster quoting — sales creates the enquiry; pricing works on the same record.",
            "Better customer service — clients check status online instead of calling for updates.",
            "Professional documents — branded PDFs and emails with your company name and logo.",
            "Clear accountability — see which salesperson or pricing user owns each job.",
            "Management visibility — reports show pipeline, revenue, and overdue payments.",
            "Secure access — clients never see other companies' data.",
        ],
    )

    add_heading(doc, "How it helps employee productivity", 1)
    add_table(
        doc,
        ["Before (typical)", "With CRM"],
        [
            ("Enquiry details in email or WhatsApp", "Structured enquiry form — nothing missed"),
            ("Pricing done in separate files", "Pricing on the same enquiry — no re-typing"),
            ("Manual quote letters", "Templates and one-click email"),
            ("Chasing shipment status by phone", "Shipment status updated once; client sees it online"),
            ("End-of-month manual totals", "Reports update from live data"),
            ("Hunting for invoice copies", "PDF download from the invoice screen"),
        ],
    )
    doc.add_paragraph(
        "Result: Less duplicate work, fewer errors, faster response to clients, "
        "more time for selling and operations."
    )

    add_heading(doc, "How management views reports", 1)

    add_heading(doc, "Step 1 — Log in", 2)
    add_bullets(
        doc,
        [
            "Open the CRM website.",
            "Enter your email and password.",
            "You land on the Dashboard (high-level numbers).",
        ],
    )

    add_heading(doc, "Step 2 — Open Reports", 2)
    add_bullets(
        doc,
        [
            "In the left sidebar, click Reports.",
            "Only management and admin roles see this menu.",
        ],
    )

    add_heading(doc, "Step 3 — Choose what to look at", 2)
    add_table(
        doc,
        ["Tab", "What you see"],
        [
            ("Executive overview", "Main KPIs: clients, enquiries, quotes, revenue"),
            ("Sales team performance", "How each salesperson is performing"),
            ("Pipeline & enquiries", "Enquiries by status, service type, routes"),
            ("Financial & AR", "Invoiced amounts, payments, overdue invoices"),
            ("Clients & export", "Top clients; Export CSV for Excel"),
            ("Operations & logistics", "Shipments and operational breakdown"),
            ("Conversion & velocity", "Quote win/loss; how long deals take"),
        ],
    )

    add_heading(doc, "Step 4 — Pick the date range", 2)
    add_bullets(
        doc,
        [
            "Use presets: This month, Last month, Year to date, etc.",
            "Or set custom From / To dates.",
        ],
    )

    add_heading(doc, "Step 5 — Use the numbers", 2)
    add_bullets(
        doc,
        [
            "KPI tiles at the top show key counts and totals.",
            "Charts show trends and breakdowns.",
            "Print the page for meetings (browser Print).",
            "Email summary — send a report snapshot to your inbox (when email is configured).",
            "Export CSV — download data for Excel.",
        ],
    )

    add_heading(doc, "Step 6 — Dashboard (quick daily check)", 2)
    doc.add_paragraph(
        "For a quick daily view, use Dashboard in the sidebar: total clients, revenue, "
        "enquiry counts, and charts. Use Dashboard for a fast look; use Reports for deeper analysis."
    )

    add_heading(doc, "What management can do vs sales", 1)
    add_table(
        doc,
        ["Management (Boss)", "Sales team"],
        [
            ("View Reports and Shipments", "Run Clients → Enquiries → Quotes → Invoices"),
            ("View all pipeline data", "Create and edit enquiries and quotes"),
            ("Assign pricing users; edit pricing lines", "Focus on winning and serving clients"),
            ("Manage Users (with admin)", "No access to Reports or user admin"),
            ("Settings (branding, email setup)", "Limited settings"),
        ],
    )

    add_heading(doc, "Client portal (for your customers)", 1)
    doc.add_paragraph(
        "When you add a client with an email, they can log in and see their enquiries, "
        "quotations, invoices, and shipments. They cannot see other clients or internal costs. "
        "This reduces phone and email load on your team."
    )

    add_heading(doc, "One-page summary", 1)
    doc.add_paragraph(
        "Logistics CRM connects the full freight sales cycle in one system: "
        "enquiry → pricing → quotation → invoice → shipment tracking. "
        "Staff work faster with shared records and email templates. "
        "Clients self-serve status online. "
        "Management opens Reports in the sidebar, picks a date range and tab, and gets KPIs, "
        "charts, print, email summary, and CSV export — without waiting for manual spreadsheets."
    )

    add_heading(doc, "Help inside the app", 1)
    add_bullets(
        doc,
        [
            "Click Help in the sidebar for the full user manual.",
            "For login or access issues, contact your system administrator.",
        ],
    )

    OUT.parent.mkdir(parents=True, exist_ok=True)
    doc.save(OUT)
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main()
