"""Built-in email templates — one default per category when none exist in DB."""
from __future__ import annotations

from typing import Any

DEFAULT_EMAIL_TEMPLATES: list[dict[str, Any]] = [
    {
        "id": "default_tpl_client_email",
        "category": "client_email",
        "name": "Default client message",
        "subjectTemplate": "Message from {{senderCompany}}",
        "bodyHtmlTemplate": (
            "<p>Hello {{recipientName}},</p>"
            "<p>{{body}}</p>"
            "<p>Kind regards,<br/>{{senderName}}<br/>{{senderEmail}}</p>"
        ),
        "isDefault": True,
        "branding": {
            "companyName": "{{senderCompany}}",
            "accentColor": "#2563eb",
            "footerNote": "This email was sent from your logistics CRM.",
        },
    },
    {
        "id": "default_tpl_internal_email",
        "category": "internal_email",
        "name": "Default internal note",
        "subjectTemplate": "[Internal] {{subjectLine}}",
        "bodyHtmlTemplate": (
            "<p>Hi team,</p>"
            "<p>{{body}}</p>"
            "<p><small>Sent by {{senderName}} ({{senderEmail}})</small></p>"
        ),
        "isDefault": True,
        "branding": {},
    },
    {
        "id": "default_tpl_enquiry",
        "category": "enquiry",
        "name": "Share enquiry (client)",
        "subjectTemplate": "Enquiry {{enquiryId}} — {{commodityDescription}}",
        "bodyHtmlTemplate": (
            "<p>Hello {{contactPerson}},</p>"
            "<p>Thank you for your interest. Below is a structured summary for enquiry "
            "<strong>{{enquiryId}}</strong> ({{customerCompanyName}}).</p>"
            "{{clientDetailsBlock}}"
            "{{enquirySummaryBlock}}"
            "{{enquiryLineItemsBlock}}"
            "{{enquiryRemarks}}"
            "<p>We will be in touch shortly.</p>"
            "<p>Best regards,<br/>{{senderName}}<br/>{{senderEmail}}</p>"
        ),
        "isDefault": True,
        "branding": {"footerNote": "If you have questions, reply to this email."},
    },
    {
        "id": "default_tpl_quotation",
        "category": "quotation",
        "name": "Share quotation (client)",
        "subjectTemplate": "Quotation {{quoteId}} — {{currency}} {{finalAmount}}",
        "bodyHtmlTemplate": (
            "<p>Hello {{clientContactName}},</p>"
            "<p>Please review our quotation <strong>{{quoteId}}</strong> for "
            "<strong>{{clientCompanyName}}</strong>.</p>"
            "{{clientDetailsBlock}}"
            "{{quotationLineItemsBlock}}"
            "{{quotationTotalsBlock}}"
            "{{quotationClientActions}}"
            "<p>{{quoteNotes}}</p>"
            "<p>Kind regards,<br/>{{senderName}}<br/>{{senderEmail}}</p>"
        ),
        "isDefault": True,
        "branding": {
            "footerNote": (
                "This quotation is subject to our standard terms. "
                "Use the buttons above to accept or decline where supported."
            ),
        },
    },
    {
        "id": "default_tpl_invoice",
        "category": "invoice",
        "name": "Share invoice (client)",
        "subjectTemplate": "Invoice {{invoiceId}} — {{currency}} {{totalAmount}}",
        "bodyHtmlTemplate": (
            "<p>Hello {{clientContactName}},</p>"
            "<p>Please find invoice <strong>{{invoiceId}}</strong> for "
            "<strong>{{clientCompanyName}}</strong> below. PDF copies of the freight invoice "
            "and bill of lading are attached when sent from the CRM.</p>"
            "{{clientDetailsBlock}}"
            "{{invoiceSummaryBlock}}"
            "{{invoiceLineItemsBlock}}"
            "{{invoiceNotesBlock}}"
            "<p>Kind regards,<br/>{{senderName}}<br/>{{senderEmail}}</p>"
        ),
        "isDefault": True,
        "branding": {
            "footerNote": (
                "Payment terms apply as stated on the invoice. "
                "Reply to this email if you have questions."
            ),
        },
    },
    {
        "id": "default_tpl_report",
        "category": "report",
        "name": "Management summary",
        "subjectTemplate": "Management report — {{periodLabel}}",
        "bodyHtmlTemplate": (
            "<p>Hello,</p>"
            "<p>Please find a summary for <strong>{{periodLabel}}</strong>.</p>"
            "{{reportSummaryTable}}"
            "<p><small>Generated {{generatedAt}} · {{salesFocusLabel}}</small></p>"
            "<p>{{senderName}} · {{senderEmail}}</p>"
        ),
        "isDefault": True,
        "branding": {
            "companyName": "Management reporting",
            "footerNote": "Confidential — for internal distribution.",
        },
    },
]
