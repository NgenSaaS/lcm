import { FaIcon } from './FaIcon'
import { FA_NAV } from '../../icons/fontAwesome'

/** Nav icons — Font Awesome (registered in icons/fontAwesome.js). */
export const navIcons = Object.fromEntries(
  Object.entries(FA_NAV).map(([key, name]) => [
    key,
    <FaIcon key={key} icon={name} className="h-5 w-5 shrink-0" aria-hidden />,
  ]),
)
