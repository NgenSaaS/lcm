import { flexRender } from '@tanstack/react-table'

export const ACTIONS_COLUMN_ID = 'actions'

export function getColumnHeaderLabel(column, table) {
  const meta = column.columnDef.meta
  if (meta?.mobileLabel) return meta.mobileLabel
  if (meta?.filterLabel) return meta.filterLabel
  const header = column.columnDef.header
  if (typeof header === 'string') return header
  for (const hg of table.getHeaderGroups()) {
    const h = hg.headers.find((x) => x.column.id === column.id)
    if (h && !h.isPlaceholder) {
      const rendered = flexRender(header, h.getContext())
      if (typeof rendered === 'string') return rendered
    }
  }
  if (column.id === ACTIONS_COLUMN_ID) return 'Actions'
  return String(column.id)
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (c) => c.toUpperCase())
}
