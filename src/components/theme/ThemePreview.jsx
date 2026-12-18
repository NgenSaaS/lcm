/**
 * Miniature of the application shell, rendered from a resolved token map.
 *
 * Used by the preset gallery so a theme can be judged before it is applied.
 * Everything is inline-styled from `tokens` rather than `var(--lcm-*)` so each
 * card can show a different theme than the one currently active.
 */

/** @param {{ tokens: Record<string, string>, fontFamily?: string, className?: string }} props */
export function ThemePreview({ tokens, fontFamily, className = '' }) {
  const rowStyle = { borderColor: tokens.border, height: '0.5rem' }

  return (
    <div
      aria-hidden
      data-theme-preview=""
      className={`flex h-24 w-full overflow-hidden border ${className}`}
      style={{ background: tokens.bg, borderColor: tokens.border, fontFamily }}
    >
      <div
        className="flex w-1/4 shrink-0 flex-col gap-1 border-r p-1.5"
        style={{ background: tokens.sidebar, borderColor: tokens.sidebarBorder }}
      >
        <div className="h-1.5 w-3/4" style={{ background: tokens.primary }} />
        <div
          className="h-1.5 w-full"
          style={{ background: tokens.sidebarActive }}
        />
        <div className="h-1.5 w-4/5" style={{ background: tokens.sidebarTextMuted, opacity: 0.5 }} />
        <div className="h-1.5 w-3/5" style={{ background: tokens.sidebarTextMuted, opacity: 0.35 }} />
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <div
          className="flex items-center justify-between border-b px-1.5 py-1"
          style={{ background: tokens.header, borderColor: tokens.border }}
        >
          <div className="h-1.5 w-8" style={{ background: tokens.headerTextMuted, opacity: 0.6 }} />
          <div className="flex gap-1">
            <div className="h-2 w-2" style={{ background: tokens.accent }} />
            <div className="h-2 w-2" style={{ background: tokens.secondary, opacity: 0.7 }} />
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-1 p-1.5">
          <div className="flex gap-1">
            <div
              className="h-4 flex-1 border"
              style={{ background: tokens.card, borderColor: tokens.border }}
            />
            <div
              className="h-4 flex-1 border"
              style={{ background: tokens.card, borderColor: tokens.border }}
            />
            <div
              className="flex h-4 flex-1 items-center justify-center"
              style={{ background: tokens.primary }}
            >
              <div className="h-1 w-4" style={{ background: tokens.primaryContrast }} />
            </div>
          </div>

          <div className="border" style={{ borderColor: tokens.border }}>
            <div className="border-b" style={{ ...rowStyle, background: tokens.tableHeader }} />
            <div className="border-b" style={{ ...rowStyle, background: tokens.card }} />
            <div className="border-b" style={{ ...rowStyle, background: tokens.tableHover }} />
            <div style={{ ...rowStyle, background: tokens.tableStripe }} />
          </div>

          <div className="flex gap-1">
            <div className="h-1.5 w-4" style={{ background: tokens.success }} />
            <div className="h-1.5 w-4" style={{ background: tokens.warning }} />
            <div className="h-1.5 w-4" style={{ background: tokens.danger }} />
            <div className="h-1.5 w-4" style={{ background: tokens.info }} />
          </div>
        </div>
      </div>
    </div>
  )
}
