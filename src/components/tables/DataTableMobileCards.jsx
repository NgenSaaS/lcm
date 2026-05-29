import { flexRender } from '@tanstack/react-table'
import { ACTIONS_COLUMN_ID, getColumnHeaderLabel } from './dataTableUtils'

export function DataTableMobileCards({ table, rows }) {
  if (!rows.length) {
    return (
      <p className="rounded-none border border-slate-200 bg-white px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-[#1e2130]">
        No rows match your filters.
      </p>
    )
  }

  return (
    <div className="crm-data-table-cards space-y-3">
      {rows.map((row) => {
        const cells = row.getVisibleCells()
        const actionCell = cells.find((c) => c.column.id === ACTIONS_COLUMN_ID)
        const dataCells = cells.filter((c) => c.column.id !== ACTIONS_COLUMN_ID)

        return (
          <article
            key={row.id}
            className="rounded-none border border-slate-200/90 bg-white shadow-sm dark:border-slate-700/80 dark:bg-[#1e2130]"
          >
            <dl className="divide-y divide-slate-100 dark:divide-slate-800">
              {dataCells.map((cell) => {
                const label = getColumnHeaderLabel(cell.column, table)
                const tdMeta = cell.column.columnDef.meta?.tdClassName ?? ''
                return (
                  <div
                    key={cell.id}
                    className="grid gap-1 px-4 py-3 sm:grid-cols-[minmax(7rem,34%)_1fr] sm:items-start sm:gap-3"
                  >
                    <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      {label}
                    </dt>
                    <dd
                      className={`min-w-0 text-sm font-medium text-slate-800 dark:text-slate-100 ${tdMeta}`}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </dd>
                  </div>
                )
              })}
            </dl>
            {actionCell ? (
              <div className="flex flex-wrap items-center justify-end gap-1 border-t border-slate-100 bg-slate-50/80 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/40">
                {flexRender(actionCell.column.columnDef.cell, actionCell.getContext())}
              </div>
            ) : null}
          </article>
        )
      })}
    </div>
  )
}
