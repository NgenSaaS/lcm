import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { HarbourIcon } from '../../icons/harbour/HarbourIcon'
import { FA_TO_HARBOUR } from '../../icons/harbour/faMap'

/** Font Awesome `size` values → em, so Harbour icons scale exactly like the FA ones. */
const FA_SIZE_EM = { '2xs': 0.625, xs: 0.75, sm: 0.875, lg: 1.25, xl: 1.5, '2xl': 2, '1x': 1, '2x': 2, '3x': 3, '4x': 4, '5x': 5 }

/**
 * App-wide icon wrapper. Draws the lean Harbour icon (inline SVG from shape data) when
 * one exists for the Font Awesome name, otherwise the registered Font Awesome icon
 * (icons/fontAwesome.js) — used for the few glyphs Harbour has no equivalent for
 * (info / warning signs, edit, delete, add-user).
 * @param {string|object} icon — FA name string (e.g. "gear") or icon definition
 */
export function FaIcon({ icon, className = '', size, style, ...rest }) {
  const name = typeof icon === 'string' ? icon.split(' ').pop().replace(/^fa-/, '') : icon?.iconName
  const harbour = name ? FA_TO_HARBOUR[name] : null
  if (harbour) {
    const em = FA_SIZE_EM[size] || 1
    return (
      <HarbourIcon
        name={harbour}
        size={`${em}em`}
        className={`hb-fa ${className}`.trim()}
        style={{ verticalAlign: '-0.125em', ...style }}
        {...rest}
      />
    )
  }
  const resolved =
    typeof icon === 'string'
      ? icon.includes(' ')
        ? icon
        : ['fas', icon]
      : icon
  return <FontAwesomeIcon icon={resolved} className={className} size={size} style={style} {...rest} />
}
