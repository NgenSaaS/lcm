import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useAppStore } from '../../store/useAppStore'
import { isApiMode } from '../../services/apiMode'
import * as crmApi from '../../services/crmApi'
import { Skeleton } from '../../components/ui/Skeleton'
import { toast } from 'sonner'
import { InvoiceDetailView } from '../../components/detailViews/ReadableEntityDetails'
import { EntityShareToolbar } from '../../components/share/EntityShareToolbar'
import { InvoiceDocumentDownloads } from './InvoiceDocumentDownloads'
import { Button } from '../../components/ui/Button'
import { canUseSalesPipeline } from '../../utils/permissions'

export function InvoicesView() {
  const { id } = useParams()
  const navigate = useNavigate()
  const role = useAppStore((s) => s.auth.user?.role)
  const clients = useAppStore((s) => s.clients)
  const invoice = useAppStore((s) => s.invoices.find((inv) => inv.id === id))
  const upsertInvoice = useAppStore((s) => s.upsertInvoice)

  const [hydrateStatus, setHydrateStatus] = useState('idle')
  const [sending, setSending] = useState(false)
  /** Tally companies when the workspace posts to more than one (managers only). */
  const [tallyCompanies, setTallyCompanies] = useState([])
  const [tallyCompanyId, setTallyCompanyId] = useState('')
  const printDetailRef = useRef(null)

  const client = useMemo(
    () => (invoice ? clients.find((c) => c.id === invoice.clientId) ?? null : null),
    [clients, invoice],
  )

  const resolveClientLabel = useMemo(() => {
    if (!invoice) return '—'
    return (
      clients.find((c) => c.id === invoice.clientId)?.companyName ||
      clients.find((c) => c.id === invoice.clientId)?.clientName ||
      '—'
    )
  }, [clients, invoice])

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
    if (!isApiMode()) return
    let cancelled = false
    crmApi
      .apiGetTallyAgent()
      .then((d) => {
        if (cancelled || !d?.available) return
        const list = d.companies || []
        setTallyCompanies(list)
        setTallyCompanyId(list.find((c) => c.isDefault)?.id || '')
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (hydrateStatus === 'missing') {
      navigate('/invoices', { replace: true })
    }
  }, [hydrateStatus, navigate])

  if (hydrateStatus === 'loading' || (hydrateStatus === 'idle' && isApiMode() && !invoice)) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-64 w-full max-w-3xl" />
      </div>
    )
  }

  if (!invoice || !id) return null

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Invoice {invoice.invoiceId || invoice.id}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">Read-only view — use Edit to change this invoice.</p>
        </div>
        {role && canUseSalesPipeline(role) ? (
          <div className="flex flex-wrap gap-2">
            {isApiMode() && invoice.paymentStatus !== 'Paid' ? (
              <Button
                type="button"
                variant="secondary"
                onClick={async () => {
                  try {
                    const link = await crmApi.apiCreateInvoicePaymentLink(id)
                    if (link?.paymentUrl) {
                      window.open(link.paymentUrl, '_blank', 'noopener,noreferrer')
                      toast.success('Payment link opened')
                    } else {
                      toast.error('No payment URL returned — check Razorpay config')
                    }
                  } catch (e) {
                    const d = e?.response?.data?.detail
                    toast.error(typeof d === 'string' ? d : e?.message || 'Payment link failed')
                  }
                }}
              >
                Collect payment
              </Button>
            ) : null}
            {isApiMode() ? (
              <>
                {tallyCompanies.length > 1 ? (
                  <select
                    aria-label="Tally company"
                    className="border border-[var(--lcm-border)] bg-transparent px-2 text-sm"
                    value={tallyCompanyId}
                    onChange={(e) => setTallyCompanyId(e.target.value)}
                  >
                    {tallyCompanies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.companyName}
                      </option>
                    ))}
                  </select>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  disabled={sending}
                  data-testid="invoice-send-to-accounting"
                  onClick={async () => {
                    setSending(true)
                    try {
                      const r = await crmApi.apiSendInvoiceToAccounting(id, {
                        tallyCompanyId: tallyCompanies.length > 1 ? tallyCompanyId : undefined,
                      })
                      toast.success(
                        r?.status === 'delivered' ? 'Already sent to your accounting software' : 'Queued for your accounting software',
                      )
                    } catch (e) {
                      const d = e?.response?.data?.detail
                      toast.error(typeof d === 'string' ? d : e?.message || 'Could not send the invoice')
                    } finally {
                      setSending(false)
                    }
                  }}
                >
                  {sending ? 'Sending…' : 'Send to accounting'}
                </Button>
              </>
            ) : null}
            <Button to={`/invoices/${id}/edit`} variant="primary">
              Edit invoice
            </Button>
          </div>
        ) : null}
      </div>

      <EntityShareToolbar kind="invoice" record={invoice} client={client} printRootRef={printDetailRef} />
      {isApiMode() ? (
        <div>
          <InvoiceDocumentDownloads invoiceId={id} />
        </div>
      ) : null}
      <div ref={printDetailRef} className="crm-print-root" data-crm-print-root>
        <InvoiceDetailView invoice={invoice} clientLabel={resolveClientLabel} />
      </div>
    </div>
  )
}
