# Freight CRM — UI mockups (Harbour design)

Static HTML mockups of the whole product in the chosen **Harbour** direction. Open `index.html` in a browser; every screen links to the others.

- **Colours:** navy `#0A1F44`, classic gold `#D4AF37`, white `#FFFFFF` — nothing else.
- **Type:** Open Sans Light (300) for text and numbers; SemiBold (600) only for small uppercase labels and buttons, for legibility.
- **Shape:** square corners everywhere (`border-radius: 0`).
- **Rule of gold:** gold marks the one next action (next-move bar, new items, missing fields, sell price, overdue money). Everything else is navy and white.
- **Structure:** white 1px lines separate panels and rows; a selected row turns white with navy text; statuses are split-flap style labels.

| Folder | What |
|---|---|
| `assets/harbour.css` | The design tokens and components every screen uses (navy theme) |
| `assets/harbour-light.css` | White theme: same components, white background, navy text and lines, gold for the next action |
| `icons/` | Harbour icon set — 62 icons: `icons/index.html` gallery, `icons/svg/hb-*.svg` files, `icons/harbour-icons.svg` sprite |
| `light/` | Every screen again in the white theme (`light/index.html`) |
| `web/` | Staff web app (35 screens) |
| `portal/` | Client portal (7 screens) |
| `android/` | Android app (17 screens, staff + client); `android/index.html` shows them side by side |
| `lane-a-lanes/` | Direction A · Lanes as a full set (59 screens) — same hard rules |
| `lane-b-desk/` | Direction B · Desk as a full set (59 screens) — same hard rules |
| `lane-c-manifest/` | Direction C · Manifest as a full set (59 screens) — same hard rules |
| `ribbon/` | **Ribbon** theme from the logo colours (navy, blue, red) and the refreshed logo — 11 screens + logo SVGs; see `ribbon/README.md` |

Sample data (Sundaram Textiles, Ramesh, Priya, ports, rates) is illustrative. Values in `[BRACKETS]` are placeholders for real figures.
The mockups follow the product rules: the AI drafts but never approves, sending to clients always needs a person, and unknown senders get no automatic draft.

## White theme

Same three colours, inverted: white background, navy text and 1px lines, classic gold for the next action.
Gold text on white is too faint to read (about 2.1:1 contrast), so the white theme never writes in gold: where the
navy theme uses gold text, the white theme uses navy SemiBold with a gold underline. Gold borders are 3px instead of 2px.

## Icon set

62 icons on a 24 px grid: 1.75 px stroke, square ends, mitred corners, no curves. Freight and module icons carry one small
gold square — the “cargo block” — which is the set’s signature; utility icons (search, close, arrows) are single-colour.
Stroke follows the text colour; the block uses the CSS variable `--hi-accent` (gold, or navy on gold surfaces).
No third-party logos: WhatsApp and similar channels use the generic chat icon.

## Directions A, B and C

The storyboard’s other three directions, built out as complete sets under the same hard rules: **every element has square
corners** and **only navy `#0A1F44`, gold `#D4AF37` and white `#FFFFFF`** — no tints and no transparency. Where a storyboard
used extra colours, the meaning moved to line style, weight or position instead.

| Folder | Direction | Signature |
|---|---|---|
| `lane-a-lanes/` | **A · Lanes** — IBM Plex Sans / Mono | Home is a transit map of your trade lanes; the navigation is a metro line; a quote is the route, leg by leg. Modes by line style: ocean solid white, air gold, road dashed. Stations are squares. |
| `lane-b-desk/` | **B · Desk** — Geist / Geist Mono, white ground | One keyboard-first inbox (J/K, A, R, ⌘K). Gold is a highlighter: numbered spans show which words each draft field came from. The ⌘K command bar turns a sentence into a numbered plan that runs only after you confirm. |
| `lane-c-manifest/` | **C · Manifest** — Archivo / Space Mono | Freight paperwork: draft enquiries are gold cargo tags (flip to check, stamp to approve), quotes are boarding passes with a tear-off stub, statuses are stamps, the pipeline is a container yard. Corners are cut (chamfered), never rounded. |

Each set: `index.html` (all screens), `web/` (35), `portal/` (7), `android/` (17, side by side in `android/index.html`), `assets/style.css`.
