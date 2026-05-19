# Client portal guide {#client-portal}

Client portal users are **external customers** of your logistics company. They sign in with their own email and password and can **view only** their own **enquiries**, **quotations**, **invoices**, **shipments**, and **reports**, plus in-app **Help**. They do not see the staff CRM (dashboard, settings, users, and so on).

## Who can use the client portal? {#portal-who}

- Your administrator or management user creates a user with role **Client portal** and links them to a **Client** record (company) in **Users**.
- Each portal login is tied to exactly **one client**. All lists and reports include only records for that client.
- Portal access requires **API mode** (the app connected to the backend database).

## How to sign in (client login) {#portal-sign-in}

1. Open the same CRM web address your provider gave you (for example `https://your-company.example.com` or local dev `http://localhost:5173`).
2. On the **login** screen, enter your company **email** (this is your username) and your password.
3. Click sign in.

**First-time password:** When your company is added to the CRM, a portal account is created automatically. Your **initial password** is the **MD5 hash** of your email address (32-character hex string). Your provider will share this with you once. On first login you **must set a new password** before using the portal.

**Password expiry:** For security, you must change your password again every **90 days**.

**After login:**

- You are taken to **Enquiries** (`/portal/enquiries`).
- You are **not** shown the staff sidebar (no Dashboard, Clients admin, Settings, etc.).
- If you try to open a staff URL manually, you are redirected back to the portal.

**Sign out:** Use **Sign out** in the top header.

**Demo / training:** If your environment uses demo accounts, only use credentials your admin created for the **Client portal** role. Staff demo emails (`admin@demo.com`, `sales@demo.com`, etc.) are for internal users, not clients.

## Pages you can access {#portal-pages}

| Page | URL | What you can do |
|------|-----|-----------------|
| **Enquiries** | `/portal/enquiries` | View your company's freight enquiries (read-only) |
| **Enquiry detail** | `/portal/enquiries/{id}` | Full enquiry summary (no edit) |
| **Quotations** | `/portal/quotations` | View quotations sent to your company |
| **Quotation detail** | `/portal/quotations/{id}` | Line items, totals, validity (read-only) |
| **Invoices** | `/portal/invoices` | View invoices for your company |
| **Invoice detail** | `/portal/invoices/{id}` | Amounts, payment status; download invoice PDF / BL when available |
| **Shipments** | `/portal/shipments` | Track shipments for your company |
| **Shipment detail** | `/portal/shipments/{tracking-id}` | Status, location, map (when available) |
| **Reports** | `/portal/reports` | Summary KPIs and charts on **your** data; export CSV |
| **Help** | `/portal/help` | Read this user manual (getting started + client portal sections) |

### Header navigation

The portal header links to **Enquiries**, **Quotations**, **Invoices**, **Shipments**, **Reports**, and **Help**, plus **Sign out**.

Everything in the portal is **view-only**. You cannot create, edit, or delete CRM records.

## Enquiries {#portal-enquiries}

The **Enquiries** list shows enquiries linked to your client account: reference, route, cargo summary, status, and dates.

- Open a row to see **Enquiry detail** with origin/destination, incoterms, dates, and status.
- Internal staff notes and technical IDs are hidden in the portal.

## Quotations {#portal-quotations}

The **Quotations** list shows quotes your provider has prepared for you.

- Open a quotation to see charges, currency, totals, and validity.
- You cannot accept or edit quotes in the portal; contact your account manager to proceed.

## Invoices {#portal-invoices}

The **Invoices** list shows billing documents for your company.

- Open an invoice for line items, amounts, due dates, and payment status.
- When your provider has attached documents, use **Download** for invoice PDF or bill of lading (if available).

## Shipments {#portal-shipments}

On **Shipments** you see tracked shipments for your company:

- **Tracking ID** — public reference (used in the detail URL).
- **Status**, **location**, and **last update**.

**Shipment detail** shows status, invoice reference (if any), map when coordinates exist, and **← All shipments** to return to the list.

## Reports {#portal-reports}

**Reports** summarizes **your** enquiries, quotations, invoices, and shipments:

- KPI cards (counts and totals where applicable).
- Charts for status breakdowns over your data.
- **Export CSV** to download a spreadsheet for your records.

Reports use the same date filters as on screen; they never include other clients' data.

## What clients cannot access {#portal-restrictions}

Client portal users **cannot**:

- View or edit **other companies'** data.
- Access staff modules: **dashboard**, **clients** admin, **users**, **settings**, **email templates**, or internal **reports** (staff version).
- Create or change enquiries, quotations, invoices, or shipments.
- See internal cost/margin fields or staff-only technical references.

Staff with roles Admin, Sales, Management, or Pricing use the main application; clients use only `/portal/*` routes.

## If login fails {#portal-login-issues}

- Confirm you are using the **client portal** account email (not a staff account).
- Ask your provider to verify your user has role **Client portal** and a **linked client**.
- Reset or receive a new password from your administrator.
- Ensure the application is running in **API mode**; without the backend, portal pages cannot load data.

## Support {#portal-support}

For new bookings, rate questions, or document requests, contact your account manager or the support email on your quotation or invoice. The portal is for **visibility and reporting** on your account; operational changes are handled by your logistics provider.
