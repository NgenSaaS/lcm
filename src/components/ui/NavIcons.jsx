import { HarbourIcon } from '../../icons/harbour/HarbourIcon'
import { NAV_TO_HARBOUR } from '../../icons/harbour/navMap'

/**
 * Nav icons — Harbour set (inline SVG from shape data; see icons/harbour).
 * Keys match the `icon` field of MainLayout's NAV entries.
 */
export const navIcons = Object.fromEntries(
  Object.entries(NAV_TO_HARBOUR).map(([key, name]) => [
    key,
    <HarbourIcon key={key} name={name} size={20} className="h-5 w-5" />,
  ]),
)
