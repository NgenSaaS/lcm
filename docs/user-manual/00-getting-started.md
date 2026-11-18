# Getting started {#getting-started}

## Sign in {#sign-in}

1. Open the CRM URL provided by your administrator.
2. Enter your **email** and **password**.

### Staff users (internal) {#sign-in-staff}

In local demo mode, example staff accounts include:

- `admin@demo.com` — full administration
- `sales@demo.com` — sales pipeline
- `pricing@demo.com` — pricing on assigned enquiries
- `boss@demo.com` — management

After sign-in, staff are routed to the **Dashboard** (`/dashboard`).

### Client portal users (external) {#sign-in-client}

Clients use the **same login page** as staff but must have a user account with role **Client portal**, created by an administrator and linked to one **Client** company.

- After sign-in, clients go to **Enquiries** (`/portal/enquiries`), not the staff dashboard.
- Clients only see portal pages: enquiries, quotations, invoices, shipments, reports (view-only), and **Help**.
- Clients cannot open staff modules (dashboard, settings, users, etc.).

See the full [Client portal guide](roles/client-portal.md) for login steps, every page you can open, and what is blocked.

## Navigation {#navigation}

**Staff:** Use the **sidebar** to move between modules (items depend on your role). **Breadcrumbs** show where you are. Open **Help** in the sidebar for this manual. **Settings** covers appearance, branding, email, and languages.

**Client portal:** Use the **header** links — **Enquiries**, **Quotations**, **Invoices**, **Shipments**, **Reports**, **Help**, and **Sign out**. There is no staff sidebar.

## Sign out {#sign-out}

Choose **Logout** at the bottom of the sidebar (staff) or **Sign out** in the portal header.

## Where your data is stored {#modes}

- **Your workspace:** Clients, enquiries, quotes, invoices and branding are stored securely on the server, so your whole team sees the same data on any device.
- **Offline demo:** If someone runs the app as an offline demo, data stays in that browser only and is not shared.
