import { FaIcon } from '../ui/FaIcon'
import { FA_TABLE } from '../../icons/fontAwesome'

/** 20px icons for DataTable row actions — Font Awesome. */
export const icons = Object.fromEntries(
  Object.entries(FA_TABLE).map(([key, name]) => [
    key,
    <FaIcon key={key} icon={name} className="h-5 w-5" aria-hidden />,
  ]),
)
