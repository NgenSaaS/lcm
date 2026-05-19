import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAppStore } from '../../store/useAppStore'
import { InvoiceForm } from './InvoiceForm'
import { mapInvoiceToForm } from './invoiceShared'
import { toast } from 'sonner'
import { isApiMode } from '../../services/apiMode'
import * as crmApi from '../../services/crmApi'
import { Skeleton } from '../../components/ui/Skeleton'

export function InvoicesEdit() {
  const { id } = useParams()
  const navigate = useNavigate()
  const invoice = useAppStore((s) => s.invoices.find((inv) => inv.id === id))
  const upsertInvoice = useAppStore((s) => s.upsertInvoice)
  const updateInvoice = useAppStore((s) => s.updateInvoice)

  const [hydrateStatus, setHydrateStatus] = useState('idle')
  const defaults = useMemo(() => (invoice ? mapInvoiceToForm(invoice) : null), [invoice])

  useEffect(() => {
    if (!id) return
    if (invoice) {
      setHydrateStatus('ready')
      return
    }
    if (!isApiMode()) {
      setHydrateStatus('missing')
      return
    }
    setHydrateStatus('loading')
    let cancelled = false
    void (async () => {
      try {
        const row = await crmApi.apiFetchInvoice(id)
        if (cancelled) return
        upsertInvoice(row)
        setHydrateStatus('ready')
      } catch (e) {
        if (cancelled) return
        const d = e?.response?.data?.detail
        toast.error(typeof d === 'string' ? d : e?.message || 'Invoice not found')
        setHydrateStatus('missing')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [id, invoice, upsertInvoice])

  useEffect(() => {
    if (hydrateStatus === 'missing') {
      navigate('/invoices', { replace: true })
    }
  }, [hydrateStatus, navigate])

  function handleSubmit(payload) {
    void (async () => {
      try {
        await updateInvoice(id, payload)
        toast.success('Invoice updated')
        navigate('/invoices', { replace: true })
      } catch (e) {
        const d = e?.response?.data?.detail
        toast.error(typeof d === 'string' ? d : e?.message || 'Could not update invoice')
      }
    })()
  }

  if (hydrateStatus === 'loading' || (hydrateStatus === 'idle' && isApiMode() && !invoice)) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-64 w-full max-w-3xl" />
      </div>
    )
  }

  if (!defaults || !id) return null

  return (
    <div className="app-page space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Edit invoice</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">Save to return to the list.</p>
      </div>
      <InvoiceForm
        key={id}
        invoiceRecordId={id}
        defaultValues={defaults}
        onSubmitRecord={handleSubmit}
        submitLabel="Save invoice"
        title="Edit invoice"
        subtitle="Update billing and items."
        accent="from-red-600 to-amber-400"
      />
    </div>
  )
}
