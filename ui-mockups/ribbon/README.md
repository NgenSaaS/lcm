# Ribbon theme — UI mockups

Static HTML mockups in the **Ribbon** theme, built from the NgenSaaS logo's own colours, plus the refreshed logo. Open `index.html` in a browser; every screen links back to it.

- **Colours:** navy `#0B2B5B` (sidebar, headings, text), blue `#1667D9` (every action, links, the selected item), red `#E1232B` (only overdue, expiring and errors), slate `#51627E` (secondary text), rule `#D6DDE8`, mist `#F4F6FA`. On navy, blue lifts to `#3D8BFF` and red to `#FF5A60`.
- **Type:** Inter Tight 200–500 only. Headings 200, text 300, labels 500 in small caps. Nothing bolder.
- **Shape:** square corners everywhere (`border-radius: 0`).
- **Ornament:** the ribbon, a 2–3 px line half red, half blue. It marks the selected sidebar item, the next-move bar and section breaks.
- **Sidebar:** grouped by workflow (Dashboard · Sales · Lead capture · Insights · Operations · Admin · Account).

| File | Screen |
|---|---|
| `logo.html` | Logo refresh: before and after, on navy, stacked, one colour, app icon and favicon |
| `theme.html` | Colours with contrast, type scale, buttons, fields, status labels, sidebar item, next move, toast |
| `login.html` | Sign in |
| `dashboard.html` | Dashboard with next move, counts and today's departures |
| `inbox.html` | Enquiry inbox and review of an AI draft |
| `quotation.html` | Quotation: carrier options, charges, sell price |
| `invoice.html` | Invoice with "Send to accounting" and Tally status |
| `tally-settings.html` | Settings → Tally agent: download, pairing code, PCs, ledgers, failed invoices |
| `tally-agent-setup.html` | The agent's setup page on the Tally PC |
| `landing.html` | Marketing landing page |
| `android.html` | Android: next move, quote, client portal |
| `assets/*.svg` | Logo files: horizontal (light and navy), mark (colour, navy, one colour), app icon, favicon |

The wordmark in `logo-horizontal*.svg` uses live text in Inter Tight; convert it to outlines before sending it to print.
The same boards are on the design canvas "NgenSaaS — Ribbon theme and logo refresh".
