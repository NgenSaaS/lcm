# Admin guide {#admin}

Admins have full access to the sales pipeline, management tools, user administration, email templates, and application settings.

## Dashboard {#admin-dashboard}

View KPIs for clients, revenue, and enquiries. Charts summarize pipeline health.

## Sales pipeline {#admin-pipeline}

- **Clients** — Create and maintain customer records (company, contacts, addresses).
- **Enquiries** — Create, edit, delete, and assign pricing users. Open **Pricing** for line items.
- **Quotations** — Build quotes from enquiries; send to clients; track accept/reject.
- **Invoices** — Issue invoices; download tax invoice and bill of lading (BL) PDFs.

## Management {#admin-management}

- **Reports** — Executive analytics; print or email summaries.
- **Shipments** — Admin tracking list; update shipment status for clients.

## Administration {#admin-admin}

- **Users** — Create staff and **client portal** users (see below).
- **Email templates** — Manage categories, subjects, bodies, and per-template branding overrides.
- **Settings** — Application name/logo/favicon, document header, Brevo, appearance, code conventions, demo data (API).

## Client portal accounts (for your customers) {#admin-client-portal}

Portal logins are **created automatically** when you add a **Client** with a mandatory **email**:

1. **Clients → New** — enter company details and a valid **email** (portal username).
2. On save, the system creates a **client portal** user. The success toast shows the **initial password** (MD5 hash of the email).
3. Share the email and initial password securely. Customers must **change the password on first login** and again every **90 days**.

Manage accounts under **Users → Client users** (display name and avatar only — email syncs from the client). **Users → App users** is for internal staff.

Customers sign in on the **same login URL** as staff; they are redirected to `/portal/enquiries` (or password change when required). They cannot access the staff CRM.

Document your clients’ experience in the [Client portal guide](../roles/client-portal.md).

## Typical workflow {#admin-workflow}

1. Configure **Settings → Application branding** and Brevo.
2. Create **Users** for sales, pricing, and management.
3. Maintain **Clients**, then **Enquiries** → assign **Pricing** → **Quotations** → **Invoices**.
4. Use **Email** actions on records to notify clients with templates.
