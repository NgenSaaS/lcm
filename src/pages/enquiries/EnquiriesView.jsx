import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAppStore } from '../../store/useAppStore'
import { isApiMode } from '../../services/apiMode'
import * as crmApi from '../../services/crmApi'
import { Skeleton } from '../../components/ui/Skeleton'
import { toast } from 'sonner'
import { EnquiryDetailView } from '../../components/detailViews/ReadableEntityDetails'
import { EntityShareToolbar } from '../../components/share/EntityShareToolbar'
import { EnquiryComplianceCard } from '../../components/compliance/EnquiryComplianceCard'
import { EnquiryMarketRatesPanel } from '../../components/carrierIntel/EnquiryMarketRatesPanel'
import { Button } from '../../components/ui/Button'
import { canEditEnquiryCore, canSeeEnquiry } from '../../utils/permissions'

export function EnquiriesView() {
  const { id } = useParams()
  const navigate = useNavigate()
  const role = useAppStore((s) => s.auth.user?.role)
  const userId = useAppStore((s) => s.auth.user?.id)
  const clients = useAppStore((s) => s.clients)
  const enquiry = useAppStore((s) => s.enquiries.find((e) => e.id === id))
  const upsertEnquiry = useAppStore((s) => s.upsertEnquiry)
  const upsertClient = useAppStore((s) => s.upsertClient)

  const [hydrateStatus, setHydrateStatus] = useState('idle')
  const printDetailRef = useRef(null)

  const client = useMemo(
    () => (enquiry ? clients.find((c) => c.id === enquiry.clientId) ?? null : null),
    [clients, enquiry],
  )

  const clientLabel = useMemo(() => {
    if (!enquiry) return '—'
    return (
      clients.find((c) => c.id === enquiry.clientId)?.companyName ||
      clients.find((c) => c.id === enquiry.clientId)?.clientName ||
      '—'
    )
  }, [clients, enquiry])

  useEffect(() => {
    if (!id) return
    if (!isApiMode()) {
      setHydrateStatus(enquiry ? 'ready' : 'missing')
      return
    }

    let cancelled = false

    async function ensureClient(clientId) {
      if (!clientId || cancelled) return
      const st = useAppStore.getState()
      if (st.clients.find((c) => c.id === clientId)) return
      try {
        upsertClient(await crmApi.apiFetchClient(clientId))
      } catch {
        /* optional */
      }
    }

    if (enquiry) {
      setHydrateStatus('ready')
      void ensureClient(enquiry.clientId)
      return () => {
        cancelled = true
      }
    }

    setHydrateStatus('loading')
    void (async () => {
      try {
        const row = await crmApi.apiFetchEnquiry(id)
        if (cancelled) return
        upsertEnquiry(row)
        setHydrateStatus('ready')
        await ensureClient(row.clientId)
      } catch (e) {
        if (cancelled) return
        const d = e?.response?.data?.detail
        toast.error(typeof d === 'string' ? d : e?.message || 'Enquiry not found')
        setHydrateStatus('missing')
      }
    })()

    return () => {
      cancelled = true
    }
  }, [id, enquiry, upsertEnquiry, upsertClient])

  useEffect(() => {
    if (hydrateStatus === 'missing') navigate('/enquiries', { replace: true })
  }, [hydrateStatus, navigate])

  useEffect(() => {
    if (hydrateStatus !== 'ready' || !enquiry || !role || !userId) return
    if (!canSeeEnquiry(role, enquiry, userId)) {
      toast.error('You do not have access to this enquiry')
      navigate('/enquiries', { replace: true })
    }
  }, [hydrateStatus, enquiry, role, userId, navigate])

  if (hydrateStatus === 'loading' || (hydrateStatus === 'idle' && isApiMode() && !enquiry)) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-64 w-full max-w-3xl" />
      </div>
    )
  }

  if (!enquiry || !id) return null

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Enquiry {enquiry.enquiryId || enquiry.id}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">Read-only view — open Edit to change this enquiry.</p>
        </div>
        {role && canEditEnquiryCore(role) ? (
          <div className="flex flex-wrap gap-2">
            {(enquiry.customsClearanceOrigin || enquiry.customsClearanceDestination) && isApiMode() ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  void (async () => {
                    try {
                      const job = await crmApi.apiCreateCustomsJob({ enquiryId: id })
                      toast.success('Customs job created')
                      navigate(`/customs/${job.id}`)
                    } catch (e) {
                      toast.error(e?.response?.data?.detail || 'Could not create customs job')
                    }
                  })()
                }}
              >
                Create customs job
              </Button>
            ) : null}
            <Button to={`/enquiries/${id}/edit`} variant="primary">
              Edit enquiry
            </Button>
          </div>
        ) : null}
      </div>

      <EntityShareToolbar kind="enquiry" record={enquiry} client={client} printRootRef={printDetailRef} />
      <EnquiryComplianceCard enquiryId={id} />
      <EnquiryMarketRatesPanel enquiry={enquiry} />
      <div ref={printDetailRef} className="crm-print-root" data-crm-print-root>
        <h2 className="mb-3 hidden text-base font-bold text-slate-900 print:block dark:text-white">
          Enquiry {enquiry.enquiryId || enquiry.id}
        </h2>
        <EnquiryDetailView enquiry={enquiry} clientLabel={clientLabel} />
      </div>
    </div>
  )
}
