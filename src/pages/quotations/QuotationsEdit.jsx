import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAppStore } from '../../store/useAppStore'
import { QuotationForm } from './QuotationForm'
import { mapQuotationToForm } from './quotationShared'
import { toast } from 'sonner'
import { Button } from '../../components/ui/Button'
import { SendBrevoEmailModal } from '../../components/email/SendBrevoEmailModal'
import { buildQuotationEmailContext, buildInternalQuotationEmailContext } from '../../services/emailPlaceholders'
import { getPublicSiteOrigin } from '../../services/publicSiteUrl'
import { isApiMode } from '../../services/apiMode'
import * as crmApi from '../../services/crmApi'
import { Skeleton } from '../../components/ui/Skeleton'

export function QuotationsEdit() {
  const { id } = useParams()
  const navigate = useNavigate()
  const quotation = useAppStore((s) => s.quotations.find((q) => q.id === id))
  const client = useAppStore((s) => s.clients.find((c) => c.id === quotation?.clientId))
  const enquiry = useAppStore((s) => s.enquiries.find((e) => e.id === quotation?.enquiryId))
  const upsertQuotation = useAppStore((s) => s.upsertQuotation)
  const upsertClient = useAppStore((s) => s.upsertClient)
  const upsertEnquiry = useAppStore((s) => s.upsertEnquiry)
  const authUser = useAppStore((s) => s.auth.user)
  const brevoSettings = useAppStore((s) => s.brevoSettings)
  const updateQuotation = useAppStore((s) => s.updateQuotation)
  const [mailOpen, setMailOpen] = useState(false)
  const [mailKey, setMailKey] = useState(0)
  const [hydrateStatus, setHydrateStatus] = useState('idle')

  const defaults = useMemo(() => (quotation ? mapQuotationToForm(quotation) : null), [quotation])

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
        /* non-fatal — form still usable */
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

  const sender = useMemo(
    () => ({
      name: authUser?.name,
      email: authUser?.email,
      company: brevoSettings.organizationName,
    }),
    [authUser?.name, authUser?.email, brevoSettings.organizationName],
  )

  const respondBaseUrl = getPublicSiteOrigin()

  const mailContextExternal = useMemo(
    () =>
      quotation
        ? buildQuotationEmailContext({
            quotation,
            client,
            enquiry,
            sender,
            respondBaseUrl,
            includeClientActions: true,
          })
        : null,
    [quotation, client, enquiry, sender, respondBaseUrl],
  )

  const mailContextInternal = useMemo(
    () =>
      quotation
        ? buildInternalQuotationEmailContext({ quotation, client, enquiry, sender, respondBaseUrl })
        : null,
    [quotation, client, enquiry, sender, respondBaseUrl],
  )

  const defaultMailTo =
    client?.contactPersonEmail?.trim() || client?.email?.trim() || enquiry?.contactEmail?.trim() || ''

  function handleSubmit(payload) {
    void (async () => {
      try {
        await updateQuotation(id, payload)
        toast.success('Quotation updated')
        navigate('/quotations', { replace: true })
      } catch (e) {
        const d = e?.response?.data?.detail
        toast.error(typeof d === 'string' ? d : e?.message || 'Could not update quotation')
      }
    })()
  }

  if (hydrateStatus === 'loading') {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-64 w-full max-w-3xl" />
      </div>
    )
  }

  if (!defaults || !quotation) return null

  return (
    <div className="app-page space-y-6">
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 dark:border-slate-700 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Edit quotation</h1>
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
            Emails include itemised pricing, client details, totals, and Accept / Decline buttons. Those links update status
            to Accepted or Rejected when opened in this same browser (local CRM data). Prefer status &quot;Sent&quot; before
            sharing with the client.
          </p>
        </div>
      </div>
      <QuotationForm
        key={id}
        defaultValues={defaults}
        onSubmitRecord={handleSubmit}
        submitLabel="Save quotation"
        title="Edit quotation"
        subtitle="Update line items and totals."
        accent="from-emerald-500 to-blue-700"
      />
      {mailContextExternal ? (
        <SendBrevoEmailModal
          key={mailKey}
          open={mailOpen}
          onClose={() => setMailOpen(false)}
          category="quotation"
          placeholderContext={mailContextExternal}
          placeholderContextInternal={mailContextInternal || mailContextExternal}
          allowAudienceToggle
          defaultTo={defaultMailTo}
          title="Share quotation (Brevo)"
        />
      ) : null}
    </div>
  )
}
