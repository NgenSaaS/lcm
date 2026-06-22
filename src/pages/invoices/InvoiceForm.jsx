import { useMemo, useRef, useState } from 'react'
import { isApiMode } from '../../services/apiMode'
import * as crmApi from '../../services/crmApi'
import { useFormClients } from '../../hooks/useFormClients'
import { useRecordsForClient } from '../../hooks/useRecordsForClient'
import { useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { LineItemRemoveButton } from '../../components/forms/LineItemRemoveButton'
import {
  DocumentLineItemField,
  DocumentLineItemRemove,
  DocumentLineItemsRow,
} from '../../components/forms/DocumentLineItemsRow'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Textarea } from '../../components/ui/Textarea'
import { FormField } from '../../components/forms/FormField'
import { FormActions } from '../../components/forms/FormActions'
import { SearchableSelect } from '../../components/forms/SearchableSelect'
import { Card } from '../../components/ui/Card'
import { useAppStore } from '../../store/useAppStore'
import { calcInvoiceTotals } from '../../utils/quoteCalculations'
import {
  clientDisplayLabel,
  clientSearchText,
  quotationDisplayLabel,
  quotationToDocumentLineItems,
} from '../../utils/documentLineItems'
import { toast } from 'sonner'
import { emptyItem, validateInvoice, buildInvoicePayload, cloneForm } from './invoiceShared'
import { InvoiceDocumentDownloads } from './InvoiceDocumentDownloads'

export function InvoiceForm({
  defaultValues,
  onSubmitRecord,
  submitLabel,
  title,
  subtitle,
  accent,
  listPath = '/invoices',
  invoiceRecordId,
}) {
  const navigate = useNavigate()
  const { clients, ensureClient } = useFormClients()
  const upsertQuotation = useAppStore((s) => s.upsertQuotation)

  const snapshotRef = useRef(cloneForm(defaultValues))
  const [form, setForm] = useState(() => cloneForm(defaultValues))
  const [errors, setErrors] = useState({})

  const totalAmount = useMemo(() => calcInvoiceTotals(form.items), [form.items])
  const paid = Number(form.paidAmount) || 0
  const dueAmount = Math.max(0, totalAmount - paid)

  const clientOptions = useMemo(
    () =>
      clients.map((c) => ({
        value: c.id,
        label: clientDisplayLabel(c),
        searchText: clientSearchText(c),
      })),
    [clients],
  )

  const { items: quotationsForClient, loading: quotationsLoading } = useRecordsForClient(
    form.clientId,
    'quotations',
  )

  const quotationOptions = useMemo(
    () =>
      quotationsForClient.map((q) => ({
        value: q.id,
        label: quotationDisplayLabel(q),
        searchText: [q.quoteId, q.status, q.clientId].filter(Boolean).join(' '),
      })),
    [quotationsForClient],
  )

  function setField(key, value) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  async function onClientChange(clientId) {
    const client = (await ensureClient(clientId)) || clients.find((c) => c.id === clientId)
    setForm((f) => {
      const next = { ...f, clientId }
      if (f.quoteId) {
        const q = quotationsForClient.find((x) => x.id === f.quoteId)
        if (!q || q.clientId !== clientId) next.quoteId = ''
      }
      if (client?.address && !f.billingAddress?.trim()) {
        next.billingAddress = client.address
      }
      return next
    })
  }

  async function onQuoteChange(quoteId) {
    if (!quoteId) {
      setForm((f) => ({ ...f, quoteId: '' }))
      return
    }
    let q = quotationsForClient.find((x) => x.id === quoteId)
    if (!q) return

    if (isApiMode()) {
      try {
        q = await crmApi.apiFetchQuotation(quoteId)
        upsertQuotation(q)
      } catch {
        toast.error('Could not load quotation details')
        return
      }
    }

    const items = quotationToDocumentLineItems(q)
    toast.success(`Loaded ${items.length} line item(s) from quotation ${q.quoteId || quoteId}`)
    setForm((f) => ({
      ...f,
      quoteId,
      clientId: q.clientId || f.clientId,
      items,
    }))
  }

  function setItem(i, key, value) {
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
    const v = validateInvoice(form)
    setErrors(v)
    if (Object.keys(v).length) return
    onSubmitRecord(buildInvoicePayload(form))
  }

  function reset() {
    setForm(cloneForm(snapshotRef.current))
    setErrors({})
  }

  return (
    <Card title={title} subtitle={subtitle} accent={accent}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <FormField label="Invoice ID" htmlFor="invoiceId" hint="Auto-generated if empty">
            <Input id="invoiceId" value={form.invoiceId} onChange={(e) => setField('invoiceId', e.target.value)} />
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
            label="Quote reference"
            htmlFor="quoteId"
            hint={
              form.clientId
                ? 'Loads the prices already chosen on that quotation (one line per item)'
                : 'Select a client first'
            }
          >
            <SearchableSelect
              id="quoteId"
              value={form.quoteId}
              onChange={onQuoteChange}
              options={quotationOptions}
              placeholder={form.clientId ? 'Search quote ID…' : 'Select client first'}
              disabled={!form.clientId}
              emptyLabel={
                quotationsLoading
                  ? 'Loading quotations…'
                  : form.clientId
                    ? 'No quotations for this client'
                    : 'Select a client first'
              }
            />
          </FormField>
          <FormField label="Due date" htmlFor="dueDate">
            <Input id="dueDate" type="date" value={form.dueDate} onChange={(e) => setField('dueDate', e.target.value)} />
          </FormField>
          <FormField label="Payment method" htmlFor="paymentMethod">
            <Select id="paymentMethod" value={form.paymentMethod} onChange={(e) => setField('paymentMethod', e.target.value)}>
              <option value="Bank transfer">Bank transfer</option>
              <option value="Card">Card</option>
              <option value="Cash">Cash</option>
              <option value="Check">Check</option>
            </Select>
          </FormField>
          <FormField label="Payment status" htmlFor="paymentStatus">
            <Select id="paymentStatus" value={form.paymentStatus} onChange={(e) => setField('paymentStatus', e.target.value)}>
              <option value="Pending">Pending</option>
              <option value="Paid">Paid</option>
              <option value="Overdue">Overdue</option>
            </Select>
          </FormField>
        </div>

        <FormField label="Billing address" htmlFor="billingAddress" error={errors.billingAddress} required>
          <Textarea id="billingAddress" rows={3} value={form.billingAddress} onChange={(e) => setField('billingAddress', e.target.value)} />
        </FormField>

        {invoiceRecordId ? <InvoiceDocumentDownloads invoiceId={invoiceRecordId} /> : null}

        <div className="w-full rounded-none border border-slate-200 p-4 dark:border-slate-700">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold">Items</h3>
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
                  <FormField label="Item" htmlFor={`in-${idx}`} error={errors[`item_${idx}_name`]} required>
                    <Input id={`in-${idx}`} value={it.name} onChange={(e) => setItem(idx, 'name', e.target.value)} />
                  </FormField>
                </DocumentLineItemField>
                <DocumentLineItemField>
                  <FormField label="Qty" htmlFor={`iq-${idx}`}>
                    <Input id={`iq-${idx}`} type="number" min="0" value={it.quantity} onChange={(e) => setItem(idx, 'quantity', e.target.value)} />
                  </FormField>
                </DocumentLineItemField>
                <DocumentLineItemField>
                  <FormField label="Price" htmlFor={`ip-${idx}`}>
                    <Input id={`ip-${idx}`} type="number" min="0" step="0.01" value={it.price} onChange={(e) => setItem(idx, 'price', e.target.value)} />
                  </FormField>
                </DocumentLineItemField>
                <DocumentLineItemField>
                  <FormField label="Tax %" htmlFor={`it-${idx}`}>
                    <Input id={`it-${idx}`} type="number" min="0" step="0.1" value={it.taxPercent} onChange={(e) => setItem(idx, 'taxPercent', e.target.value)} />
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
          <FormField label="Paid amount (USD)" htmlFor="paidAmount">
            <Input id="paidAmount" type="number" min="0" step="0.01" value={form.paidAmount} onChange={(e) => setField('paidAmount', e.target.value)} />
          </FormField>
          <div className="rounded-none bg-slate-100 p-4 text-sm dark:bg-slate-800">
            <p className="font-semibold">Computed</p>
            <p>Total amount: ${totalAmount.toFixed(2)}</p>
            <p>Paid: ${paid.toFixed(2)}</p>
            <p className="text-lg font-black text-blue-700 dark:text-blue-300">Due: ${dueAmount.toFixed(2)}</p>
          </div>
        </div>

        <FormActions onReset={reset} onCancel={() => navigate(listPath)}>
          <Button type="submit" variant="primary">
            {submitLabel}
          </Button>
        </FormActions>
      </form>
    </Card>
  )
}
