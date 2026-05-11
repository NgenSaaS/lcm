import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAppStore } from '../../store/useAppStore'
import { isApiMode } from '../../services/apiMode'
import * as crmApi from '../../services/crmApi'
import { Skeleton } from '../../components/ui/Skeleton'
import { toast } from 'sonner'
import { QuotationDetailView } from '../../components/detailViews/ReadableEntityDetails'
import { EntityShareToolbar } from '../../components/share/EntityShareToolbar'
import { Button } from '../../components/ui/Button'
import { canUseSalesPipeline } from '../../utils/permissions'

export function QuotationsView() {
  const { id } = useParams()
  const navigate = useNavigate()
  const role = useAppStore((s) => s.auth.user?.role)
  const clients = useAppStore((s) => s.clients)
  const enquiries = useAppStore((s) => s.enquiries)
  const quotation = useAppStore((s) => s.quotations.find((q) => q.id === id))
  const upsertQuotation = useAppStore((s) => s.upsertQuotation)
  const upsertClient = useAppStore((s) => s.upsertClient)
  const upsertEnquiry = useAppStore((s) => s.upsertEnquiry)

  const [hydrateStatus, setHydrateStatus] = useState('idle')
  const printDetailRef = useRef(null)

  const client = useMemo(
    () => (quotation ? clients.find((c) => c.id === quotation.clientId) ?? null : null),
    [clients, quotation],
  )
  const enquiry = useMemo(
    () => (quotation ? enquiries.find((e) => e.id === quotation.enquiryId) ?? null : null),
    [enquiries, quotation],
  )

  const clientLabel = useMemo(() => {
    if (!quotation) return '—'
    return (
      clients.find((c) => c.id === quotation.clientId)?.companyName ||
      clients.find((c) => c.id === quotation.clientId)?.clientName ||
      '—'
    )
  }, [clients, quotation])

  useEffect(() => {
    if (!id) return
    if (!isApiMode()) {
      setHydrateStatus(quotation ? 'ready' : 'missing')
      return
    }

    let cancelled = false

    async function enrichRelated(currentId) {
      const st = useAppStore.getState()
      const q2 = st.quotations.find((x) => x.id === currentId)
      if (!q2 || cancelled) return
      try {
        if (q2.clientId && !st.clients.find((c) => c.id === q2.clientId)) {
          upsertClient(await crmApi.apiFetchClient(q2.clientId))
        }
        const st3 = useAppStore.getState()
        const q3 = st3.quotations.find((x) => x.id === currentId)
        if (cancelled || !q3) return
        if (q3.enquiryId && !st3.enquiries.find((e) => e.id === q3.enquiryId)) {
          upsertEnquiry(await crmApi.apiFetchEnquiry(q3.enquiryId))
        }
      } catch {
        /* non-fatal */
      }
    }

    if (quotation) {
      setHydrateStatus('ready')
      void enrichRelated(id)
      return () => {
        cancelled = true
      }
    }

    setHydrateStatus('loading')
    void (async () => {
      try {
        const row = await crmApi.apiFetchQuotation(id)
        if (cancelled) return
        upsertQuotation(row)
        setHydrateStatus('ready')
        await enrichRelated(id)
      } catch (e) {
        if (cancelled) return
        const d = e?.response?.data?.detail
        toast.error(typeof d === 'string' ? d : e?.message || 'Quotation not found')
        setHydrateStatus('missing')
      }
    })()

    return () => {
      cancelled = true
    }
  }, [id, quotation, upsertQuotation, upsertClient, upsertEnquiry])

  useEffect(() => {
    if (hydrateStatus === 'missing') navigate('/quotations', { replace: true })
  }, [hydrateStatus, navigate])

  if (hydrateStatus === 'loading' || (hydrateStatus === 'idle' && isApiMode() && !quotation)) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-64 w-full max-w-3xl" />
      </div>
    )
  }

  if (!quotation || !id) return null

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Quotation {quotation.quoteId || quotation.id}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">Read-only view — open Edit to change this quotation.</p>
        </div>
        {role && canUseSalesPipeline(role) ? (
          <Button to={`/quotations/${id}/edit`} variant="primary">
            Edit quotation
          </Button>
        ) : null}
      </div>

      <EntityShareToolbar kind="quotation" record={quotation} client={client} enquiry={enquiry} printRootRef={printDetailRef} />
      <div ref={printDetailRef} className="crm-print-root" data-crm-print-root>
        <h2 className="mb-3 hidden text-base font-bold text-slate-900 print:block dark:text-white">
          Quotation {quotation.quoteId || quotation.id}
        </h2>
        <QuotationDetailView quotation={quotation} clientLabel={clientLabel} />
      </div>
    </div>
  )
}
