import { useEffect, useState } from 'react'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { buildEnquiryPriceSelectionRows } from '../../utils/documentLineItems'

/**
 * Let user confirm one price option per enquiry line before loading quotation items.
 * @param {{ open: boolean, enquiry: object | null, onConfirm: (selections: Record<string, string>) => void, onCancel: () => void }} props
 */
export function EnquiryPriceSelectionModal({ open, enquiry, onConfirm, onCancel }) {
  const rows = enquiry ? buildEnquiryPriceSelectionRows(enquiry) : []
  const [draft, setDraft] = useState({})

  useEffect(() => {
    if (!open || !enquiry) return
    const initial = {}
    for (const row of buildEnquiryPriceSelectionRows(enquiry)) {
      initial[row.lineItemId] = row.defaultSelectedKey
    }
    setDraft(initial)
  }, [open, enquiry])

  function setChoice(lineItemId, optionKey) {
    setDraft((d) => ({ ...d, [lineItemId]: optionKey }))
  }

  function handleConfirm() {
    onConfirm(draft)
  }

  const pricedRows = rows.filter((r) => r.options.length > 0)

  return (
    <Modal open={open} title="Select prices for quotation" onClose={onCancel} wide>
      <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">
        This enquiry has multiple price options on one or more lines. Choose one price per line (lowest price
        pre-selected). Only your choices will be added to the quotation.
      </p>

      <div className="max-h-[50vh] space-y-4 overflow-y-auto pr-1">
        {pricedRows.map((row) => (
          <fieldset
            key={row.lineItemId}
            className="border border-slate-200 p-4 dark:border-slate-600"
          >
            <legend className="px-1 text-sm font-bold text-slate-900 dark:text-white">
              {row.description}
              <span className="ml-2 font-normal text-slate-500">Qty {row.quantity}</span>
            </legend>
            <div className="mt-2 space-y-2">
              {row.options.map((opt) => {
                const checked = draft[row.lineItemId] === opt.key
                const isMin = opt.key === row.defaultSelectedKey
                return (
                  <label
                    key={opt.key}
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
                      onChange={() => setChoice(row.lineItemId, opt.key)}
                    />
                    <span className="min-w-0 flex-1 font-medium text-slate-800 dark:text-slate-100">{opt.label}</span>
                    <span className="shrink-0 tabular-nums text-slate-700 dark:text-slate-200">
                      {opt.currency} {opt.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    {isMin ? (
                      <span className="shrink-0 bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                        Lowest
                      </span>
                    ) : null}
                  </label>
                )
              })}
            </div>
          </fieldset>
        ))}

        {rows.filter((r) => !r.options.length).length ? (
          <p className="text-sm text-slate-500">
            Lines without pricing will be added with price 0:{' '}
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
