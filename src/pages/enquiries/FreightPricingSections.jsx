import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Card } from '../../components/ui/Card'
import { FormField } from '../../components/forms/FormField'
import { LineItemRemoveButton } from '../../components/forms/LineItemRemoveButton'
import {
  emptyLineItem,
  linePrimaryPricingUserId,
  pricingLineSourceLabel,
} from './enquiryShared'

/** Auto-synced pricing rows + manual extras; one pricing user dropdown per row. */
export function FreightPricingLineItemsSection({
  form,
  setForm,
  pricingUsers,
  errors,
  sectionAccent,
  fdCardTone = 'freight',
}) {
  const lineItems = form.lineItems?.length ? form.lineItems : [emptyLineItem()]
  const cargoLines = form.cargoLines || []

  function setLine(i, key, value) {
    setForm((f) => ({
      ...f,
      lineItems: (f.lineItems || []).map((row, idx) => (idx === i ? { ...row, [key]: value } : row)),
    }))
  }

  function setLinePricingUser(lineIndex, userId) {
    setForm((f) => ({
      ...f,
      lineItems: (f.lineItems || []).map((li, idx) =>
        idx === lineIndex ? { ...li, assignedPricingUserIds: userId ? [userId] : [] } : li,
      ),
    }))
  }

  function addLine() {
    setForm((f) => ({ ...f, lineItems: [...(f.lineItems || []), emptyLineItem()] }))
  }

  function removeLine(i) {
    const li = lineItems[i]
    if (li?.sourceKey) return
    setForm((f) => ({
      ...f,
      lineItems: (f.lineItems || []).length > 1 ? (f.lineItems || []).filter((_, idx) => idx !== i) : f.lineItems,
    }))
  }

  return (
    <Card
      tone={fdCardTone}
      title="Pricing line items"
      subtitle="One row per cargo line and per additional service. Choose who prices each row."
      accent={sectionAccent}
    >
      <p className="mb-2 text-sm text-slate-600 dark:text-slate-400">
        Rows fill in automatically from your <strong className="font-medium text-slate-800 dark:text-slate-200">cargo lines</strong>{' '}
        and <strong className="font-medium text-slate-800 dark:text-slate-200">additional services</strong> in section 2.
      </p>
      <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
        Edit descriptions or quantities before submit; pick one pricing user per line (or leave as &ldquo;Not assigned&rdquo;
        to use the default team below). Turning a service on or off in section 2 adds or removes its row here.
      </p>
      {errors?.lineItems ? <p className="mb-2 text-sm text-rose-600">{errors.lineItems}</p> : null}

      <div className="space-y-3">
        {lineItems.map((li, i) => {
          const sourceLabel = pricingLineSourceLabel(li, cargoLines)
          const isSynced = Boolean(li.sourceKey)
          const lineDescError =
            errors?.lineItems && !String(li.description || '').trim() ? errors.lineItems : undefined
          return (
            <div
              key={li.id || i}
              className="border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-600 dark:bg-slate-800/50"
            >
              <div className="grid items-start gap-2 md:grid-cols-[1fr_5rem_minmax(11rem,1fr)_2.25rem]">
                <FormField
                  label="Description"
                  htmlFor={`pricing-desc-${i}`}
                  required
                  error={lineDescError}
                >
                  <Input
                    id={`pricing-desc-${i}`}
                    placeholder="Line description"
                    value={li.description}
                    onChange={(e) => setLine(i, 'description', e.target.value)}
                  />
                  {sourceLabel ? (
                    <p className="mt-1 text-[0.625rem] font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-400">
                      {sourceLabel}
                    </p>
                  ) : null}
                </FormField>
                <FormField label="Qty" htmlFor={`pricing-qty-${i}`}>
                  <Input
                    id={`pricing-qty-${i}`}
                    type="number"
                    min="1"
                    step="1"
                    placeholder="Qty"
                    value={li.quantity}
                    onChange={(e) => setLine(i, 'quantity', e.target.value)}
                  />
                </FormField>
                <FormField label="Pricing user" htmlFor={`pricing-user-${i}`}>
                  {pricingUsers.length > 0 ? (
                    <Select
                      id={`pricing-user-${i}`}
                      value={linePrimaryPricingUserId(li)}
                      onChange={(e) => setLinePricingUser(i, e.target.value)}
                    >
                      <option value="">Not assigned</option>
                      {pricingUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({u.email})
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <p className="py-2 text-xs text-amber-700 dark:text-amber-300">Add pricing-role users under Users.</p>
                  )}
                </FormField>
                <LineItemRemoveButton
                  disabled={isSynced || lineItems.length <= 1}
                  title={isSynced ? 'Filled from section 2 — remove the cargo line or service there instead' : 'Remove line'}
                  onClick={() => removeLine(i)}
                />
              </div>
            </div>
          )
        })}
        <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={addLine}>
          Add line item
        </Button>
      </div>
    </Card>
  )
}

/** Enquiry-wide default assignees for rows left as Not assigned. */
export function FreightPricingTeamSection({
  form,
  setForm,
  pricingUsers,
  sectionAccent,
  fdCardTone = 'freight',
}) {
  function togglePricingUser(uid) {
    setForm((f) => {
      const cur = new Set(f.assignedPricingUserIds || [])
      if (cur.has(uid)) cur.delete(uid)
      else cur.add(uid)
      return { ...f, assignedPricingUserIds: [...cur] }
    })
  }

  function applyDefaultPricingToUnassigned() {
    const primary = (form.assignedPricingUserIds || [])[0]
    if (!primary) return
    setForm((f) => ({
      ...f,
      lineItems: (f.lineItems || []).map((li) => {
        if ((li.assignedPricingUserIds || []).length) return li
        return { ...li, assignedPricingUserIds: [primary] }
      }),
    }))
  }

  return (
    <Card
      tone={fdCardTone}
      title="Pricing team (default)"
      subtitle='Used only for rows where "Pricing user" is left as Not assigned'
      accent={sectionAccent}
    >
      {pricingUsers.length === 0 ? (
        <p className="text-sm text-amber-700 dark:text-amber-300">No pricing-role users yet — create them under Users (admin).</p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-3">
            {pricingUsers.map((u) => (
              <label key={u.id} className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-slate-300"
                  checked={(form.assignedPricingUserIds || []).includes(u.id)}
                  onChange={() => togglePricingUser(u.id)}
                />
                <span>
                  {u.name} <span className="text-slate-500">({u.email})</span>
                </span>
              </label>
            ))}
          </div>
          <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={applyDefaultPricingToUnassigned}>
            Apply default team to all unassigned rows
          </Button>
        </div>
      )}
    </Card>
  )
}
