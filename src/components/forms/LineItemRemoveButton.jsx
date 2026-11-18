import { IconButton } from '../ui/IconButton'
import { icons } from '../icons/TableActionIcons'

/**
 * Trash icon for removing a dynamic form row. Native tooltip via `title`.
 * Pair with `DocumentLineItemRemove` on quotation/invoice rows for vertical alignment.
 * @param {{ title?: string, disabled?: boolean, onClick: () => void }} props
 */
export function LineItemRemoveButton({ title = 'Remove line', disabled, onClick }) {
  return (
    <IconButton action="delete" title={title} showLabel={false} disabled={disabled} onClick={onClick}>
      {icons.trash}
    </IconButton>
  )
}
