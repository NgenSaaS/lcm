import { HARBOUR_ICONS } from './harbourIcons.js'

/**
 * Harbour icon — inline SVG drawn from shape data (no files, no metadata).
 * Stroke follows `currentColor`; the gold “cargo block” follows `--hi-accent`
 * (defaults to the theme accent), so it can be switched to navy on gold surfaces.
 *
 * Decorative by default (aria-hidden). Pass `title` for a meaningful, standalone icon.
 */
export function HarbourIcon({ name, size = 20, title, className = '', style, ...rest }) {
  const icon = HARBOUR_ICONS[name]
  if (!icon) return null
  const labelled = typeof title === 'string' && title.length > 0
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="square"
      strokeLinejoin="miter"
      className={`hb-icon shrink-0 ${className}`.trim()}
      style={style}
      role={labelled ? 'img' : undefined}
      aria-hidden={labelled ? undefined : true}
      aria-label={labelled ? title : undefined}
      focusable="false"
      data-icon={name}
      {...rest}
    >
      {icon.shapes.map((s, i) => {
        const accentStyle = s.acc ? { fill: 'var(--hi-accent, var(--lcm-accent, #D4AF37))', stroke: 'none' } : undefined
        const solid = s.fill ? { fill: 'currentColor', stroke: 'none' } : undefined
        if (s.t === 'r') {
          return <rect key={i} x={s.x} y={s.y} width={s.w} height={s.h} style={accentStyle || solid} />
        }
        return <path key={i} d={s.d} strokeDasharray={s.dash} style={accentStyle || solid} />
      })}
    </svg>
  )
}

export default HarbourIcon
