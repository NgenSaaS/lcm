import { useId, useMemo, useRef, useState } from 'react'
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useIsLgScreen } from '../../hooks/useMediaQuery'
import { useAppStore } from '../../store/useAppStore'
import { DENSITY_OPTIONS } from '../../theme/tokens'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Button } from '../ui/Button'
import { DataTableMobileCards } from './DataTableMobileCards'

const VIRTUALIZE_MIN_ROWS = 80

/** Stable TanStack factories — recreating them every render rebuilds row models. */
const getCoreRowModelStable = getCoreRowModel()
const getSortedRowModelStable = getSortedRowModel()
const getFilteredRowModelStable = getFilteredRowModel()
const getPaginationRowModelStable = getPaginationRowModel()

/**
 * Virtual row estimate is read from the density table rather than hardcoded, so
 * retuning a density cannot silently desync the scroll padding.
 */
const VIRTUAL_ROW_HEIGHT = Object.fromEntries(
  DENSITY_OPTIONS.map((d) => [d.value, Number.parseFloat(d.vars.densityRowH) * 16]),
)

/**
 * Row/cell chrome. Vertical padding comes from `--lcm-density-cell-pad-y` via
 * the `.crm-data-table` rules in index.css, so density switching needs no JS.
 */
const ROW_CLASS =
  'lcm-transition border-b border-[var(--lcm-border)] hover:bg-[var(--lcm-table-hover)]'
const CELL_CLASS = 'px-3 align-middle text-[var(--lcm-text)] lg:px-4'

/**
 * Striping is driven by the row index, not `odd:`/`even:`, because the virtual
 * padding rows shift `nth-child` parity and make the bands flicker while scrolling.
 */
const stripeClass = (index) =>
  index % 2 === 0 ? 'bg-[var(--lcm-card)]' : 'bg-[var(--lcm-table-stripe)]'

/**
 * Virtual scroll padding rows. They must be exactly the height the virtualizer
 * asked for, so they opt out of the density row-height and cell-padding rules.
 */
const SPACER_CLASS = 'crm-data-table__spacer'

function defaultGlobalFilter(row, _columnId, filterValue) {
  const q = String(filterValue || '').toLowerCase()
  if (!q) return true
  return row.getAllCells().some((cell) => {
    const v = cell.getValue()
    if (v == null) return false
    return String(v).toLowerCase().includes(q)
  })
}

export function DataTable({
  columns,
  data,
  pageSize = 10,
  /** Client-side First/Prev/Next/Last. Set false when the page uses server Load more instead. */
  paginate = true,
  enableRowSelection = false,
  globalFilter: controlledGlobal,
  onGlobalFilterChange,
  /** Extra controls (e.g. Import / Export) — rendered in the toolbar row next to filters, above the table */
  toolbar = null,
  /** Virtualize body when row count exceeds threshold (smoother with 200+ loaded rows). */
  virtualize = null,
}) {
  const isLg = useIsLgScreen()
  const tableUid = useId()
  const [sorting, setSorting] = useState([])
  const [columnFilters, setColumnFilters] = useState([])
  const [rowSelection, setRowSelection] = useState({})
  const [internalGlobal, setInternalGlobal] = useState('')
  const globalFilter = controlledGlobal ?? internalGlobal
  const setGlobalFilter = onGlobalFilterChange ?? setInternalGlobal
  const density = useAppStore((s) => s.density)

  const useVirtual =
    isLg && (virtualize ?? (Array.isArray(data) && data.length >= VIRTUALIZE_MIN_ROWS))
  const useClientPages = paginate && !useVirtual

  const table = useReactTable({
    data,
    columns,
    state: { sorting, columnFilters, globalFilter, rowSelection },
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onGlobalFilterChange: setGlobalFilter,
    onRowSelectionChange: enableRowSelection ? setRowSelection : undefined,
    enableRowSelection,
    globalFilterFn: defaultGlobalFilter,
    getCoreRowModel: getCoreRowModelStable,
    getSortedRowModel: getSortedRowModelStable,
    getFilteredRowModel: getFilteredRowModelStable,
    ...(useClientPages
      ? {
          getPaginationRowModel: getPaginationRowModelStable,
          initialState: { pagination: { pageSize } },
        }
      : {}),
  })

  const { rows } = table.getRowModel()
  const parentRef = useRef(null)
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => VIRTUAL_ROW_HEIGHT[density] ?? VIRTUAL_ROW_HEIGHT.comfortable,
    overscan: 8,
  })

  const filterableColumns = useMemo(
    () => table.getAllColumns().filter((c) => c.columnDef.meta?.filter),
    [table],
  )

  const virtualRows = useVirtual ? virtualizer.getVirtualItems() : null
  const paddingTop = virtualRows?.length ? virtualRows[0].start : 0
  const paddingBottom = virtualRows?.length
    ? virtualizer.getTotalSize() - virtualRows[virtualRows.length - 1].end
    : 0

  return (
    <div className="crm-data-table min-w-0 space-y-3">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="w-full min-w-0 md:max-w-md">
          <label
            htmlFor={`${tableUid}-search`}
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[var(--lcm-text-muted)]"
          >
            Search
          </label>
          <Input
            id={`${tableUid}-search`}
            type="search"
            placeholder="Search all columns…"
            value={globalFilter ?? ''}
            onChange={(e) => setGlobalFilter(e.target.value)}
          />
        </div>
        {filterableColumns.length > 0 || toolbar ? (
          <div className="flex w-full min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end md:w-auto md:max-w-none md:flex-1 md:justify-end">
            {filterableColumns.length > 0 ? (
              <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                {filterableColumns.map((col) => {
                  const meta = col.columnDef.meta
                  const val = col.getFilterValue() ?? ''
                  if (meta.filter === 'select') {
                    return (
                      <div key={col.id} className="min-w-0 flex-1 sm:min-w-[140px] sm:flex-none">
                        <label
                          htmlFor={`${tableUid}-f-${col.id}`}
                          className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[var(--lcm-text-muted)]"
                        >
                          {meta.filterLabel || col.id}
                        </label>
                        <Select
                          id={`${tableUid}-f-${col.id}`}
                          value={val}
                          onChange={(e) => col.setFilterValue(e.target.value || undefined)}
                        >
                          <option value="">All</option>
                          {(meta.options || []).map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </Select>
                      </div>
                    )
                  }
                  return (
                    <div key={col.id} className="min-w-0 flex-1 sm:min-w-[120px] sm:flex-none">
                      <label
                        htmlFor={`${tableUid}-f-${col.id}`}
                        className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[var(--lcm-text-muted)]"
                      >
                        {meta.filterLabel || col.id}
                      </label>
                      <Input
                        id={`${tableUid}-f-${col.id}`}
                        value={val}
                        onChange={(e) => col.setFilterValue(e.target.value || undefined)}
                        placeholder="Filter…"
                      />
                    </div>
                  )
                })}
              </div>
            ) : null}
            {toolbar ? (
              <div className="flex w-full flex-shrink-0 flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
                {toolbar}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {useVirtual ? (
        <p className="text-xs text-[var(--lcm-text-muted)]">
          Showing {rows.length} rows. Use search or the filters to narrow the list.
        </p>
      ) : null}

      {!isLg ? (
        <DataTableMobileCards table={table} rows={rows} />
      ) : (
        <div
          ref={useVirtual ? parentRef : undefined}
          className={`lcm-scrollbar crm-table-scroll crm-data-table__scroll crm-data-table lcm-elev-sm border border-[var(--lcm-border)] bg-[var(--lcm-card)] ${
            useVirtual ? 'max-h-[min(70vh,640px)] overflow-auto' : ''
          }`}
        >
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead className={useVirtual ? 'sticky top-0 z-10' : undefined}>
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id} className="border-b border-[var(--lcm-border)] bg-[var(--lcm-table-header)]">
                  {hg.headers.map((header) => {
                    const thMeta = header.column.columnDef.meta?.thClassName ?? ''
                    return (
                      <th
                        key={header.id}
                        className={`whitespace-nowrap px-3 text-xs font-bold uppercase tracking-wider text-[var(--lcm-text-muted)] lg:px-4 ${thMeta}`}
                      >
                        {header.isPlaceholder ? null : (
                          <button
                            type="button"
                            className="lcm-transition inline-flex max-w-[12rem] items-center gap-1 truncate text-[var(--lcm-text)] hover:text-[var(--lcm-primary)] xl:max-w-none"
                            onClick={header.column.getToggleSortingHandler()}
                          >
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            {{
                              asc: ' ▲',
                              desc: ' ▼',
                            }[header.column.getIsSorted()] ?? null}
                          </button>
                        )}
                      </th>
                    )
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={columns.length} className="px-3 py-8 text-center text-[var(--lcm-text-muted)]">
                    No rows match your filters.
                  </td>
                </tr>
              ) : useVirtual ? (
                <>
                  {paddingTop > 0 ? (
                    <tr className={SPACER_CLASS} aria-hidden>
                      <td colSpan={columns.length} style={{ height: paddingTop }} />
                    </tr>
                  ) : null}
                  {virtualRows.map((vRow) => {
                    const row = rows[vRow.index]
                    return (
                      <tr
                        key={row.id}
                        className={`${ROW_CLASS} ${stripeClass(vRow.index)}`}
                      >
                        {row.getVisibleCells().map((cell) => {
                          const tdMeta = cell.column.columnDef.meta?.tdClassName ?? ''
                          return (
                            <td
                              key={cell.id}
                              className={`${CELL_CLASS} ${tdMeta}`}
                            >
                              {flexRender(cell.column.columnDef.cell, cell.getContext())}
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
                  {paddingBottom > 0 ? (
                    <tr className={SPACER_CLASS} aria-hidden>
                      <td colSpan={columns.length} style={{ height: paddingBottom }} />
                    </tr>
                  ) : null}
                </>
              ) : (
                rows.map((row, index) => (
                  <tr
                    key={row.id}
                    className={`${ROW_CLASS} ${stripeClass(index)}`}
                  >
                    {row.getVisibleCells().map((cell) => {
                      const tdMeta = cell.column.columnDef.meta?.tdClassName ?? ''
                      return (
                        <td
                          key={cell.id}
                          className={`${CELL_CLASS} ${tdMeta}`}
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      )
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {useClientPages ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-[var(--lcm-text-muted)]">
            Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount() || 1}
            {enableRowSelection && Object.keys(rowSelection).length
              ? ` · ${Object.keys(rowSelection).length} selected`
              : ''}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="ghost" disabled={!table.getCanPreviousPage()} onClick={() => table.setPageIndex(0)}>
              First
            </Button>
            <Button type="button" variant="ghost" disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}>
              Prev
            </Button>
            <Button type="button" variant="ghost" disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}>
              Next
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={!table.getCanNextPage()}
              onClick={() => table.setPageIndex(table.getPageCount() - 1)}
            >
              Last
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
