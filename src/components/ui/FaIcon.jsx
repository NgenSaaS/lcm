import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'

/**
 * App-wide Font Awesome wrapper — icons must be registered in icons/fontAwesome.js.
 * @param {string|object} icon — FA name string (e.g. "gear") or icon definition
 */
export function FaIcon({ icon, className = '', size, ...rest }) {
  const resolved =
    typeof icon === 'string'
      ? icon.includes(' ')
        ? icon
        : ['fas', icon]
      : icon
  return (
    <FontAwesomeIcon
      icon={resolved}
      className={className}
      size={size}
      {...rest}
    />
  )
}
