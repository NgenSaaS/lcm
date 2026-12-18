# Intuit / Zoho / Xero marketplace listing checklist

Do **not** submit until design-partner volume and sandbox soak pass.

## Shared

- [ ] Support email / incident contact documented
- [ ] In-app Connect UX reviewed (Settings → Accounting sync)
- [ ] Token encryption + disconnect revoke verified
- [ ] Rate-limit / retry behaviour documented for reviewers
- [ ] Sample screenshots (no customer PII)
- [ ] Subprocessor list updated (Intuit, Zoho, Xero)
- [ ] Staging soak ≥50 invoices + payments; zero duplicate `accounting_remote_ids`

## Intuit (QuickBooks)

- [ ] Production Intuit app + privacy policy URL + redirect URIs
- [ ] Sandbox → production promote path documented

## Zoho Books

- [ ] Zoho API console production client + DC redirects (`in` / `com` / `eu`)

## Xero

- [ ] Xero app (confidential) + Demo Company soak
- [ ] Redirect: `/api/integrations/accounting/oauth/xero/callback`
- [ ] Scopes: `openid profile email accounting.transactions accounting.contacts accounting.settings.read offline_access`
- [ ] Webhook URL + `XERO_WEBHOOK_KEY`; Intent-to-receive returns 200
- [ ] Account Code + TaxType mapping guidance in help/docs
- [ ] Marketplace / partner listing submission after soak evidence
