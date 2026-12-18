import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useAppStore } from '../../store/useAppStore'
import { InvoiceForm } from './InvoiceForm'
import { mapInvoiceToForm } from './invoiceShared'
import { toast } from 'sonner'
import { Button } from '../../components/ui/Button'
import { SendBrevoEmailModal } from '../../components/email/SendBrevoEmailModal'
import {
  buildInvoiceEmailContext,
  buildInternalInvoiceEmailContext,
} from '../../services/emailPlaceholders'
import { loadInvoiceBrevoAttachments } from '../../services/invoiceEmailAttachments'
import { isApiMode } from '../../services/apiMode'
import * as crmApi from '../../services/crmApi'
import { Skeleton } from '../../components/ui/Skeleton'

export function InvoicesEdit() {
  const { id } = useParams()
  const navigate = useNavigate()
  const invoice = useAppStore((s) => s.invoices.find((inv) => inv.id === id))
  const client = useAppStore((s) => s.clients.find((c) => c.id === invoice?.clientId))
  const upsertInvoice = useAppStore((s) => s.upsertInvoice)
  const upsertClient = useAppStore((s) => s.upsertClient)
  const updateInvoice = useAppStore((s) => s.updateInvoice)
  const authUser = useAppStore((s) => s.auth.user)
  const brevoSettings = useAppStore((s) => s.brevoSettings)

  const [hydrateStatus, setHydrateStatus] = useState('idle')
  const [mailOpen, setMailOpen] = useState(false)
  const [mailKey, setMailKey] = useState(0)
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
    if (!id || !isApiMode()) return
    const cid = invoice?.clientId
    if (!cid) return
    const st = useAppStore.getState()
    if (st.clients.find((c) => c.id === cid)) return
    void (async () => {
      try {
        upsertClient(await crmApi.apiFetchClient(cid))
      } catch {
        /* optional */
      }
    })()
  }, [id, invoice?.clientId, upsertClient])

  useEffect(() => {
    if (hydrateStatus === 'missing') {
      navigate('/invoices', { replace: true })
    }
  }, [hydrateStatus, navigate])

  const sender = useMemo(
    () => ({
      name: authUser?.name,
      email: authUser?.email,
      company: brevoSettings.organizationName,
    }),
    [authUser?.name, authUser?.email, brevoSettings.organizationName],
  )

  const mailContextExternal = useMemo(
    () => (invoice ? buildInvoiceEmailContext({ invoice, client, sender }) : null),
    [invoice, client, sender],
  )

  const mailContextInternal = useMemo(
    () => (invoice ? buildInternalInvoiceEmailContext({ invoice, client, sender }) : null),
    [invoice, client, sender],
  )

  const defaultMailTo = client?.contactPersonEmail?.trim() || client?.email?.trim() || ''

  const attachmentLoader = useCallback(
    (options) => {
      if (!id || isApiMode()) return Promise.resolve([])
      return loadInvoiceBrevoAttachments(id, options)
    },
    [id],
  )

  const serverInvoiceShareId = id && isApiMode() ? id : undefined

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

  if (!defaults || !id || !invoice) return null

  return (
    <div className="app-page space-y-6">
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 dark:border-slate-700 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Edit invoice</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">Save to return to the list.</p>
        </div>
        <div className="flex flex-col items-stretch gap-2 sm:items-end">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setMailKey((k) => k + 1)
              setMailOpen(true)
            }}
          >
            Share via Brevo
          </Button>
          <p className="max-w-xs text-right text-[11px] leading-snug text-slate-500 dark:text-slate-400">
            Emails include client details, invoice summary, and line items.
            {isApiMode() ? ' Choose which PDFs to attach in the send dialog.' : ' PDF attachments are not available in the offline demo.'}
          </p>
        </div>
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
      {mailContextExternal ? (
        <SendBrevoEmailModal
          key={mailKey}
          open={mailOpen}
          onClose={() => setMailOpen(false)}
          category="invoice"
          placeholderContext={mailContextExternal}
          placeholderContextInternal={mailContextInternal || mailContextExternal}
          allowAudienceToggle
          defaultTo={defaultMailTo}
          attachmentLoader={attachmentLoader}
          serverInvoiceShareId={serverInvoiceShareId}
          showInvoiceAttachmentOptions={Boolean(serverInvoiceShareId || attachmentLoader)}
          title="Send invoice by e-mail"
        />
      ) : null}
    </div>
  )
}
