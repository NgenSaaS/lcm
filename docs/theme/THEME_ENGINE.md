# LCM theme engine

A theme swap in LCM is a single style write on `<html>`. Presets ship colour,
elevation, typeface and motion timing; every component reads `var(--lcm-*)` and
knows nothing about which theme is active.

## Non-negotiables

1. **Zero border radius.** `src/index.css` enforces
   `*, *::before, *::after { border-radius: 0 !important }` inside `@layer base`.
   Only `.allow-round` (avatars, spinner rings, the quick-enquiry FAB) opts out.
   A preset cannot re-introduce rounding.
2. **Themes change appearance, not layout.** Colour, shadow, typeface family,
   elevation, accents, hover and animation timing are themeable. Spacing scale,
   component dimensions, grid, type scale, radius and focus visibility are not.
3. **No hardcoded chrome colours.** New components use `var(--lcm-*)`. Hex
   literals and `slate-*` utilities for chrome surfaces do not survive review.
4. **WCAG AA.** `npm run theme:audit` checks every preset, mode and brand
   palette against the text/surface pairs users read all day. It must pass.

## Runtime surface

| `<html>` attribute | Values |
|--------------------|--------|
| `data-theme` | `freightDesk`, `metronic`, `tailAdmin`, `apex`, `vuexy`, `phoenix` |
| `data-mode` | `light` \| `dark` (store also supports `system`) |
| `data-density` | `comfortable` \| `compact` \| `dense` |
| `data-motion` | `fast` \| `normal` \| `slow` |
| `data-chrome` | Typography personality only (`freightDesk` = mono micro-cap labels) |
| `.dark` class | Kept in sync so Tailwind's `dark:` variant still works |

## Architecture

```mermaid
flowchart LR
  presets[theme/presets/*.js]
  store[Zustand appearance slice]
  provider[ThemeProvider]
  apply[applyThemeToDocument]
  html["html data-* + inline --lcm-*"]
  ui[UI primitives]

  presets --> store
  store --> provider
  provider --> apply
  apply --> html
  html --> ui
```

| File | Responsibility |
|------|----------------|
| `src/theme/tokens.js` | Token contract, colour maths, derivation, density and motion tables |
| `src/theme/presets/*.js` | The six design languages (light + dark colour maps) |
| `src/theme/primaryPalettes.js` | Named brand colours for the Theme Manager |
| `src/theme/fontPairs.js` | Selectable Google Font pairs (IBM Plex default) |
| `src/theme/applyTheme.js` | Resolution, DOM write, font lazy-loading, FOUC bootstrap |
| `src/theme/ThemeProvider.jsx` | Store → DOM sync |
| `src/theme/useSystemColorScheme.js` | Live `prefers-color-scheme` for `system` mode |
| `src/theme/useMotion.js` | Framer Motion timings that match the CSS variables |
| `src/theme/chromeThemes.js` | Deprecated adapter for the old `chromeTheme` API |
| `src/pages/settings/SettingsAppearance.jsx` | Theme Manager UI |
| `src/components/theme/*` | Preview, segmented control, token field, header shortcut |

## Override precedence

```
preset defaults → mode palette (light|dark) → user overrides[mode] → derivation
```

Overrides are stored per mode, so tuning the light palette never disturbs dark.
Derived values (`primaryHover`, `primarySoft`, `primaryContrast`, `primaryInk`,
`focusRing`, `sidebarBrand`, shadows) are always recomputed from the final
colours — you never set them by hand.

## Fonts

Appearance stores `fontPairId` (default `ibmPlex` = IBM Plex Sans + Mono).
Catalog: `src/theme/fontPairs.js`. Resolution order for typefaces:

```
fontPairId catalog → preset.fonts fallback → system-ui / ui-monospace
```

`ensureThemeFonts` injects one Google Fonts stylesheet with `display=swap`,
dedupes by URL, and preconnects to `fonts.googleapis.com` / `fonts.gstatic.com`.
There is no blocking `@import` in `index.css` for webfonts — first paint uses
system fallbacks until the active pair arrives.

## Token reference

Brand and feedback tokens each expose the same family:

```
--lcm-primary            base colour
--lcm-primary-hover      same hue, shifted by --lcm-hover-intensity
--lcm-primary-soft       tint mixed into the surface (badge / row-hover fills)
--lcm-primary-contrast   readable ink on the solid fill
--lcm-primary-ink        readable ink on the *soft* fill
```

Shell, data and type tokens:

```
--lcm-bg  --lcm-surface  --lcm-surface-elevated  --lcm-card  --lcm-header
--lcm-sidebar  --lcm-sidebar-hover  --lcm-sidebar-active  --lcm-sidebar-border
--lcm-sidebar-text  --lcm-sidebar-text-muted  --lcm-sidebar-active-text
--lcm-sidebar-brand  --lcm-sidebar-brand-alt
--lcm-header-text  --lcm-header-text-muted
--lcm-border  --lcm-border-strong
--lcm-table-header  --lcm-table-hover  --lcm-table-stripe
--lcm-text  --lcm-text-muted  --lcm-link  --lcm-icon
--lcm-focus-ring  --lcm-ring  --lcm-overlay  --lcm-scrim
--lcm-shadow-sm | -md | -lg
--lcm-density-control-h | -row-h | -gap | -pad-x | -pad-y | -cell-pad-y
--lcm-motion-fast | -medium | -slow | -ease | -scale
--lcm-font-sans  --lcm-font-mono
```

`sidebar-brand` exists because some presets run a dark navigation rail in light
mode: brand ink there must resolve against the panel, not the page.

Legacy `--color-va-*` variables are written as aliases of the `--lcm-*` set so
un-migrated screens stay theme-aware. Do not add new `--color-va-*` references;
the alias block in `applyTheme.js` is deleted once the last one is gone.

## Adding a preset

1. Copy `src/theme/presets/tailAdmin.js` to `src/theme/presets/<id>.js`.
2. Set `id`, `label`, `description`, `chromeFamily` (`freightDesk` for mono
   micro-cap labels, otherwise `vuestic`), and `fonts` — including
   `googleFonts` as a preset baseline. **User-selected typefaces** come from
   Theme Manager `fontPairId` (`src/theme/fontPairs.js`); the active pair is
   lazy-loaded with `display=swap` via `ensureThemeFonts`. Preset `fonts` are
   only used if a pair entry is incomplete.
3. Fill the `light` and `dark` colour maps. Roughly 20 colours is enough;
   anything omitted is derived.
4. Optionally tune `hoverIntensity`, `shadowIntensity`, `motionMultiplier`.
5. Register it in `src/theme/presets/index.js`.
6. Run `npm run theme:audit` and fix any contrast failures.

No component, CSS file or store change is needed.

## Motion guidelines

- Animate `transform` and `opacity` only — both are GPU-composited.
- Easing is always ease-out: `var(--lcm-motion-ease)`.
- Durations come from `--lcm-motion-fast|medium|slow` (clamped to 90–420ms; the
  design range is 150–300ms at normal speed). Use the `.lcm-transition` class for
  CSS transitions and `useMotion()` for Framer Motion.
- `prefers-reduced-motion: reduce` collapses CSS transitions to 1ms and
  `useMotion()` durations to 0.

## Accessibility rules

- Body text and UI text clear 4.5:1; large/secondary text clears 3:1. Enforced
  by `scripts/theme-audit.mjs`.
- `:focus-visible` draws a 2px `--lcm-primary` outline with a 2px offset. Never
  remove it; a theme cannot override it.
- Every control group in the Theme Manager is a real `radiogroup` with arrow-key
  navigation and a single tab stop.
- The advanced token editor warns inline when an override drops a text pair
  below AA rather than silently accepting it.

## Responsive rules

Desktop-first. Density affects control and row height only, so breakpoints stay
identical across themes. The sidebar collapses to icons at `md` and becomes an
overlay drawer below it; the header shortcut hides its label under `sm`.

## Coding standards

- Chrome colour: `var(--lcm-*)` only.
- Control sizing: `--lcm-density-*`, not fixed `py-*` values.
- Do not add `rounded-*`; the reset makes it dead code.
- Do not read `chromeTheme` or `uiTheme`; use `themeId` and `colorMode`.
- Keep `applyThemeToDocument` the single DOM writer — no component should set
  theme variables or toggle `.dark` itself.

## Verification checklist

```
npm run theme:audit                 # contrast + resolution across all presets
npx vitest run src/theme/theme.test.js
```

Manual pass:

- Switch all six presets — chrome updates instantly, no flash on reload.
- Set colour mode to Auto, flip the OS theme — the app follows.
- Change the brand palette — buttons, links, sidebar active, badges, focus
  rings and form labels all move together.
- Switch font pairs — chrome typeface updates; Network shows only the active
  Google Fonts CSS (display=swap); no blank FOIT flash.
- Switch density — control and table row heights change, no layout breaks
  (check a virtualized list of 200+ rows for scroll drift).
- Override a token, reload — it persists; Reset restores the preset value.
- Radius audit — buttons, cards, inputs, modals, tables and sidebar are square;
  only avatars, the loader ring and the quick-enquiry FAB are round.

## Deferred to Phase 2+

Enterprise table suite (virtual scroll with column resize/pin, saved filters,
context menu), kanban/calendar/command palette kits, floating sidebar with
favourites and workspace switcher, Lucide icon migration, TypeScript + shadcn
rewrite, and server-persisted per-tenant themes.
