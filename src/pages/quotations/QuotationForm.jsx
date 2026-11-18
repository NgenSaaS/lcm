import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Button } from '../../components/ui/Button'
import { LineItemRemoveButton } from '../../components/forms/LineItemRemoveButton'
import {
  DocumentLineItemField,
  DocumentLineItemRemove,
  DocumentLineItemsRow,
} from '../../components/forms/DocumentLineItemsRow'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { FormField, RequiredLegend } from '../../components/forms/FormField'
import { ErrorSummary } from '../../components/forms/ErrorSummary'
import { useFormDraft } from '../../hooks/useFormDraft'
import { FormActions } from '../../components/forms/FormActions'
import { SearchableSelect } from '../../components/forms/SearchableSelect'
import { Card } from '../../components/ui/Card'
import { useAppStore } from '../../store/useAppStore'
import { isApiMode } from '../../services/apiMode'
import * as crmApi from '../../services/crmApi'
import { useFormClients } from '../../hooks/useFormClients'
import { useRecordsForClient } from '../../hooks/useRecordsForClient'
import { calcQuoteTotals } from '../../utils/quoteCalculations'
import { EnquiryPriceSelectionModal } from '../../components/quotations/EnquiryPriceSelectionModal'
import {
  buildUserNameById,
  clientDisplayLabel,
  clientSearchText,
  documentLineItemsFromEnquirySelections,
  enquiryDisplayLabel,
  enquiryNeedsPriceSelection,
} from '../../utils/documentLineItems'
import { toast } from 'sonner'
import { emptyItem, validateQuotation, buildQuotationPayload, cloneForm } from './quotationShared'

export function QuotationForm({
  defaultValues,
  onSubmitRecord,
  submitLabel,
  title,
  subtitle,
  accent,
  listPath = '/quotations',
  /** When set, unsaved input is kept on this device and offered back next time. */
  draftName = null,
}) {
  const navigate = useNavigate()
  const { clients } = useFormClients()
  const users = useAppStore((s) => s.users)
  const upsertEnquiry = useAppStore((s) => s.upsertEnquiry)

  const snapshotRef = useRef(cloneForm(defaultValues))
  const [form, setForm] = useState(() => cloneForm(defaultValues))
  const [errors, setErrors] = useState({})
  const [submitAttempted, setSubmitAttempted] = useState(false)
  const errorSummaryRef = useRef(null)
  const draft = useFormDraft(draftName || 'quotation-unused', form, {
    enabled: Boolean(draftName),
    isEmpty: (f) => !f.clientId && !(f.items || []).some((it) => String(it.name || '').trim()),
    onRestore: (data) => setForm(cloneForm({ ...defaultValues, ...data })),
  })

  // After the first failed save, re-check as people type so messages clear once fixed.
  useEffect(() => {
    if (submitAttempted) setErrors(validateQuotation(form))
  }, [form, submitAttempted])
  const [priceModalOpen, setPriceModalOpen] = useState(false)
  const [pendingEnquiry, setPendingEnquiry] = useState(null)
  const [previousEnquiryId, setPreviousEnquiryId] = useState(() => defaultValues.enquiryId || '')

  const { items: enquiriesForClient, loading: enquiriesLoading } = useRecordsForClient(
    form.clientId,
    'enquiries',
  )

  const totals = useMemo(() => calcQuoteTotals(form.items, form.discount), [form.items, form.discount])
  const userNameById = useMemo(() => buildUserNameById(users), [users])

  const clientOptions = useMemo(
    () =>
      clients.map((c) => ({
        value: c.id,
        label: clientDisplayLabel(c),
        searchText: clientSearchText(c),
      })),
    [clients],
  )

  const enquiryOptions = useMemo(
    () =>
      enquiriesForClient.map((en) => ({
        value: en.id,
        label: enquiryDisplayLabel(en),
        searchText: [en.enquiryId, en.commodityDescription, en.description, en.status, en.serviceType]
          .filter(Boolean)
          .join(' '),
      })),
    [enquiriesForClient],
  )

  function clearFieldError(key) {
    setErrors((prev) => {
      if (!prev[key]) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  function setField(key, value) {
    clearFieldError(key)
    setForm((f) => ({ ...f, [key]: value }))
  }

  function onClientChange(clientId) {
    clearFieldError('clientId')
    setForm((f) => {
      const next = { ...f, clientId: String(clientId || '').trim() }
      if (f.enquiryId) {
        const en = enquiriesForClient.find((e) => e.id === f.enquiryId)
        if (!en || en.clientId !== next.clientId) next.enquiryId = ''
      }
      return next
    })
  }

  function applyEnquiryToForm(en, selectionsByLineId) {
    setForm((f) => ({
      ...f,
      enquiryId: en.id,
      clientId: String(en.clientId || f.clientId || '').trim(),
      items: documentLineItemsFromEnquirySelections(en, selectionsByLineId, userNameById),
    }))
    clearFieldError('clientId')
    setPreviousEnquiryId(en.id)
  }

  async function onEnquiryChange(enquiryId) {
    if (!enquiryId) {
      setForm((f) => ({ ...f, enquiryId: '' }))
      setPreviousEnquiryId('')
      setPendingEnquiry(null)
      setPriceModalOpen(false)
      return
    }

    let en = enquiriesForClient.find((e) => e.id === enquiryId)
    if (!en) return

    setForm((f) => ({
      ...f,
      enquiryId,
      clientId: String(en.clientId || f.clientId || '').trim(),
    }))
    clearFieldError('clientId')

    if (isApiMode()) {
      try {
        en = await crmApi.apiFetchEnquiry(enquiryId)
        upsertEnquiry(en)
      } catch {
        toast.error('Could not load enquiry details')
        return
      }
    }

    if (enquiryNeedsPriceSelection(en)) {
      setPreviousEnquiryId(form.enquiryId)
      setPendingEnquiry(en)
      setPriceModalOpen(true)
      setForm((f) => ({
        ...f,
        enquiryId,
        clientId: String(en.clientId || f.clientId || '').trim(),
      }))
      return
    }

    applyEnquiryToForm(en)
  }

  function onPriceSelectionConfirm(selectionsByLineId) {
    if (!pendingEnquiry) return
    const items = documentLineItemsFromEnquirySelections(
      pendingEnquiry,
      selectionsByLineId,
      userNameById,
    )
    applyEnquiryToForm(pendingEnquiry, selectionsByLineId)
    setPendingEnquiry(null)
    setPriceModalOpen(false)
    const labeled = items.filter((it) => it.priceOptionLabel).length
    toast.success(
      labeled
        ? `Added ${items.length} line(s) with selected prices (${labeled} include option & quoter).`
        : `Added ${items.length} line(s) with selected prices.`,
    )
  }

  function onPriceSelectionCancel() {
    setPriceModalOpen(false)
    setPendingEnquiry(null)
    setForm((f) => ({ ...f, enquiryId: previousEnquiryId }))
  }

  function setItem(i, key, value) {
    clearFieldError(`item_${i}_name`)
    setForm((f) => ({
      ...f,
      items: f.items.map((row, idx) => (idx === i ? { ...row, [key]: value } : row)),
    }))
  }

  function addLine() {
    setForm((f) => ({ ...f, items: [...f.items, emptyItem()] }))
  }

  function removeLine(i) {
    setForm((f) => ({ ...f, items: f.items.filter((_, idx) => idx !== i) }))
  }

  function handleSubmit(e) {
    e.preventDefault()
    const v = validateQuotation(form)
    setErrors(v)
    setSubmitAttempted(true)
    if (Object.keys(v).length) {
      requestAnimationFrame(() => {
        errorSummaryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        errorSummaryRef.current?.focus({ preventScroll: true })
      })
      return
    }
    // The page clears the draft once the server accepts the save.
    onSubmitRecord(buildQuotationPayload(form), { clearDraft: draft.clear })
  }

  function reset() {
    setForm(cloneForm(snapshotRef.current))
    setErrors({})
    setSubmitAttempted(false)
  }

  return (
    <>
      <EnquiryPriceSelectionModal
        open={priceModalOpen}
        enquiry={pendingEnquiry}
        users={users}
        onConfirm={onPriceSelectionConfirm}
        onCancel={onPriceSelectionCancel}
      />
      <Card title={title} subtitle={subtitle} accent={accent}>
      {draft.pendingDraft ? (
        <div className="lcm-error-summary mb-4" style={{ borderColor: 'var(--lcm-info)', background: 'var(--lcm-info-soft)', color: 'var(--lcm-info-ink)' }}>
          <p className="text-sm font-semibold">You have an unsaved quotation from {draft.pendingDraft.savedAtLabel} on this device.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" variant="primary" onClick={draft.restore}>
              Continue draft
            </Button>
            <Button type="button" variant="ghost" onClick={draft.discard}>
              Start fresh
            </Button>
          </div>
        </div>
      ) : null}
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <RequiredLegend />
        <ErrorSummary
          ref={errorSummaryRef}
          errors={errors}
          labels={Object.fromEntries(
            Object.keys(errors).map((k) => {
              const m = /^item_(\d+)_name$/.exec(k)
              return [k, k === 'clientId' ? 'Client' : m ? `Line ${Number(m[1]) + 1} item name` : 'Line items']
            }),
          )}
          targets={Object.fromEntries(
            Object.keys(errors).map((k) => {
              const m = /^item_(\d+)_name$/.exec(k)
              return [k, m ? `n-${m[1]}` : k]
            }),
          )}
        />
        <div className="grid gap-4 md:grid-cols-2">
          <FormField label="Quote number" htmlFor="quoteId" hint="Leave blank and we number it for you.">
            <Input id="quoteId" value={form.quoteId} onChange={(e) => setField('quoteId', e.target.value)} />
          </FormField>
          <FormField label="Client" htmlFor="clientId" error={errors.clientId} required>
            <SearchableSelect
              id="clientId"
              value={form.clientId}
              onChange={onClientChange}
              options={clientOptions}
              placeholder="Search client name or email…"
              error={Boolean(errors.clientId)}
              emptyLabel="No clients match your search"
            />
          </FormField>
          <FormField
            label="Enquiry reference"
            htmlFor="enquiryId"
            hint={
              form.clientId
                ? 'Select an enquiry — multiple prices will prompt you to choose one per line'
                : 'Select a client first'
            }
          >
            <SearchableSelect
              id="enquiryId"
              value={form.enquiryId}
              onChange={onEnquiryChange}
              options={enquiryOptions}
              placeholder={form.clientId ? 'Search enquiry ID…' : 'Select client first'}
              disabled={!form.clientId}
              emptyLabel={
                enquiriesLoading
                  ? 'Loading enquiries…'
                  : form.clientId
                    ? 'No enquiries for this client'
                    : 'Select a client first'
              }
            />
          </FormField>
          <FormField label="Status" htmlFor="status">
            <Select id="status" value={form.status} onChange={(e) => setField('status', e.target.value)}>
              <option value="Draft">Draft</option>
              <option value="Sent">Sent</option>
              <option value="Accepted">Accepted</option>
              <option value="Rejected">Rejected</option>
            </Select>
          </FormField>
        </div>

        <div className="w-full rounded-none border border-slate-200 p-4 dark:border-slate-700">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">Line items</h3>
            <Button type="button" variant="primary" className="!py-1 !text-xs" onClick={addLine}>
              + Add line
            </Button>
          </div>
          <div className="w-full space-y-3">
            {form.items.map((it, idx) => (
              <DocumentLineItemsRow
                key={idx}
                className="rounded-none border border-dashed border-slate-300 p-3 dark:border-slate-600"
              >
                <DocumentLineItemField>
                  <FormField label="Item name" htmlFor={`n-${idx}`} error={errors[`item_${idx}_name`]} required>
                    <Input id={`n-${idx}`} value={it.name} onChange={(e) => setItem(idx, 'name', e.target.value)} />
                    {it.priceOptionLabel ? (
                      <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400" aria-label="Price option">
                        {it.priceOptionLabel}
                      </p>
                    ) : null}
                  </FormField>
                </DocumentLineItemField>
                <DocumentLineItemField>
                  <FormField label="Qty" htmlFor={`q-${idx}`}>
                    <Input
                      id={`q-${idx}`}
                      type="number"
                      min="0"
                      step="1"
                      value={it.quantity}
                      onChange={(e) => setItem(idx, 'quantity', e.target.value)}
                    />
                  </FormField>
                </DocumentLineItemField>
                <DocumentLineItemField>
                  <FormField label="Price" htmlFor={`p-${idx}`}>
                    <Input
                      id={`p-${idx}`}
                      type="number"
                      min="0"
                      step="0.01"
                      value={it.price}
                      onChange={(e) => setItem(idx, 'price', e.target.value)}
                    />
                  </FormField>
                </DocumentLineItemField>
                <DocumentLineItemField>
                  <FormField label="Tax %" htmlFor={`t-${idx}`}>
                    <Input
                      id={`t-${idx}`}
                      type="number"
                      min="0"
                      step="0.1"
                      value={it.taxPercent}
                      onChange={(e) => setItem(idx, 'taxPercent', e.target.value)}
                    />
                  </FormField>
                </DocumentLineItemField>
                <DocumentLineItemRemove>
                  <LineItemRemoveButton
                    disabled={form.items.length <= 1}
                    onClick={() => removeLine(idx)}
                  />
                </DocumentLineItemRemove>
              </DocumentLineItemsRow>
            ))}
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <FormField label="Discount (USD)" htmlFor="discount">
            <Input
              id="discount"
              type="number"
              min="0"
              step="0.01"
              value={form.discount}
              onChange={(e) => setField('discount', e.target.value)}
            />
          </FormField>
          <div className="rounded-none bg-slate-100 p-4 text-sm dark:bg-slate-800">
            <p className="font-semibold text-slate-800 dark:text-slate-100">Totals (update as you type)</p>
            <p>Subtotal: ${totals.subtotal.toFixed(2)}</p>
            <p>Tax: ${totals.taxTotal.toFixed(2)}</p>
            <p>Before discount: ${totals.total.toFixed(2)}</p>
            <p className="text-lg font-black text-emerald-700 dark:text-emerald-400">Final: ${totals.finalAmount.toFixed(2)}</p>
          </div>
        </div>

        <FormActions onReset={reset} onCancel={() => navigate(listPath)} sticky status={draft.statusText}>
          <Button type="submit" variant="primary">
            {submitLabel}
          </Button>
        </FormActions>
      </form>
    </Card>
    </>
  )
}
