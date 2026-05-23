import { useEffect, useMemo, useState } from 'react'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { buildEnquiryPriceSelectionRows, buildUserNameById } from '../../utils/documentLineItems'
import { quotationPriceOptionSubtitle } from '../../pages/enquiries/enquiryShared'

function PriceOptionRow({ opt, row, checked, onSelect }) {
  const isMin = opt.key === row.defaultSelectedKey
  const displayLabel =
    opt.optionCode && opt.quotedByName
      ? quotationPriceOptionSubtitle(opt.optionCode, opt.quotedByName)
      : opt.label

  return (
    <label
      className={`flex cursor-pointer items-center gap-3 border px-3 py-2 text-sm transition ${
        checked
          ? 'border-[var(--color-va-blue)] bg-[var(--color-va-blue-soft)] dark:bg-slate-800'
          : 'border-slate-200 hover:border-slate-300 dark:border-slate-600'
      }`}
    >
      <input
        type="radio"
        name={`price-${row.lineItemId}`}
        className="h-4 w-4 accent-[var(--color-va-blue)]"
        checked={checked}
        onChange={onSelect}
      />
      <span className="min-w-0 flex-1 font-medium text-slate-800 dark:text-slate-100">{displayLabel}</span>
      <span className="shrink-0 tabular-nums text-slate-700 dark:text-slate-200">
        {opt.currency} {opt.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
      </span>
      {opt.rank && opt.rank <= 3 ? (
        <span className="shrink-0 bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-sky-800 dark:bg-sky-900/40 dark:text-sky-300">
          #{opt.rank} lowest
        </span>
      ) : null}
      {isMin ? (
        <span className="shrink-0 bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
          Selected
        </span>
      ) : null}
    </label>
  )
}

/**
 * Let user confirm one price option per enquiry line before loading quotation items.
 * @param {{ open: boolean, enquiry: object | null, users?: { id?: string, name?: string, email?: string }[], onConfirm: (selections: Record<string, string>) => void, onCancel: () => void }} props
 */
export function EnquiryPriceSelectionModal({ open, enquiry, users = [], onConfirm, onCancel }) {
  const userNameById = useMemo(() => buildUserNameById(users), [users])
  const rows = enquiry ? buildEnquiryPriceSelectionRows(enquiry, userNameById) : []
  const [draft, setDraft] = useState({})
  const [expandedLines, setExpandedLines] = useState({})

  useEffect(() => {
    if (!open || !enquiry) return
    const initial = {}
    for (const row of buildEnquiryPriceSelectionRows(enquiry, userNameById)) {
      initial[row.lineItemId] = row.defaultSelectedKey
    }
    setDraft(initial)
    setExpandedLines({})
  }, [open, enquiry, userNameById])

  function setChoice(lineItemId, optionKey) {
    setDraft((d) => ({ ...d, [lineItemId]: optionKey }))
  }

  function toggleExpanded(lineItemId) {
    setExpandedLines((e) => ({ ...e, [lineItemId]: !e[lineItemId] }))
  }

  function handleConfirm() {
    onConfirm(draft)
  }

  const pricedRows = rows.filter((r) => r.options.length > 0)

  return (
    <Modal open={open} title="Select prices for quotation" onClose={onCancel} wide>
      <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">
        Quotes from all assigned pricing users are combined per line. Additional services selected on the enquiry
        are included as separate lines. The three lowest prices are shown first (lowest pre-selected). Each option
        shows who quoted it.
      </p>

      <div className="max-h-[50vh] space-y-4 overflow-y-auto pr-1">
        {pricedRows.map((row) => {
          const moreCount = row.totalQuoteCount - row.topThreeOptions.length
          const showMore = expandedLines[row.lineItemId]
          const extraOptions = row.options.filter((o) => !o.isTopThree)

          return (
            <fieldset
              key={row.lineItemId}
              className="border border-slate-200 p-4 dark:border-slate-600"
            >
              <legend className="px-1 text-sm font-bold text-slate-900 dark:text-white">
                {row.description}
                <span className="ml-2 font-normal text-slate-500">
                  Qty {row.quantity} · {row.totalQuoteCount} quote{row.totalQuoteCount === 1 ? '' : 's'}
                </span>
              </legend>
              <div className="mt-2 space-y-2">
                {row.topThreeOptions.map((opt) => (
                  <PriceOptionRow
                    key={opt.key}
                    opt={opt}
                    row={row}
                    checked={draft[row.lineItemId] === opt.key}
                    onSelect={() => setChoice(row.lineItemId, opt.key)}
                  />
                ))}

                {moreCount > 0 ? (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      className="!py-1 !text-xs"
                      onClick={() => toggleExpanded(row.lineItemId)}
                    >
                      {showMore ? 'Hide' : 'Show'} {moreCount} more quote{moreCount === 1 ? '' : 's'}
                    </Button>
                    {showMore
                      ? extraOptions.map((opt) => (
                          <PriceOptionRow
                            key={opt.key}
                            opt={opt}
                            row={row}
                            checked={draft[row.lineItemId] === opt.key}
                            onSelect={() => setChoice(row.lineItemId, opt.key)}
                          />
                        ))
                      : null}
                  </>
                ) : null}
              </div>
            </fieldset>
          )
        })}

        {rows.filter((r) => !r.options.length).length ? (
          <p className="text-sm text-slate-500">
            Lines without pricing (including additional services) will be added with price 0 so you can enter rates on
            the quotation form:{' '}
            {rows
              .filter((r) => !r.options.length)
              .map((r) => r.description)
              .join(', ')}
          </p>
        ) : null}
      </div>

      <div className="mt-6 flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-700">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" variant="primary" onClick={handleConfirm}>
          Add selected prices to quotation
        </Button>
      </div>
    </Modal>
  )
}
