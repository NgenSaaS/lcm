import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useAppStore } from '../../store/useAppStore'
import { isApiMode } from '../../services/apiMode'
import * as crmApi from '../../services/crmApi'
import { Skeleton } from '../../components/ui/Skeleton'
import { toast } from 'sonner'
import { ClientDetailView } from '../../components/detailViews/ReadableEntityDetails'
import { EntityShareToolbar } from '../../components/share/EntityShareToolbar'
import { Button } from '../../components/ui/Button'
import { canUseSalesPipeline } from '../../utils/permissions'
import { ClientContactIdentifiersCard } from '../../components/automation/ClientContactIdentifiersCard'

export function ClientsView() {
  const { id } = useParams()
  const navigate = useNavigate()
  const role = useAppStore((s) => s.auth.user?.role)
  const client = useAppStore((s) => s.clients.find((c) => c.id === id))
  const upsertClient = useAppStore((s) => s.upsertClient)
  const [hydrateStatus, setHydrateStatus] = useState('idle')
  const printDetailRef = useRef(null)

  useEffect(() => {
    if (!id) return
    if (!isApiMode()) {
      setHydrateStatus(client ? 'ready' : 'missing')
      return
    }

    let cancelled = false
    if (client) {
      setHydrateStatus('ready')
      return () => {
        cancelled = true
      }
    }

    setHydrateStatus('loading')
    void (async () => {
      try {
        const row = await crmApi.apiFetchClient(id)
        if (cancelled) return
        upsertClient(row)
        setHydrateStatus('ready')
      } catch (e) {
        if (cancelled) return
        const d = e?.response?.data?.detail
        toast.error(typeof d === 'string' ? d : e?.message || 'Client not found')
        setHydrateStatus('missing')
      }
    })()

    return () => {
      cancelled = true
    }
  }, [id, client, upsertClient])

  useEffect(() => {
    if (hydrateStatus === 'missing') navigate('/clients', { replace: true })
  }, [hydrateStatus, navigate])

  if (hydrateStatus === 'loading' || (hydrateStatus === 'idle' && isApiMode() && !client)) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-64 w-full max-w-3xl" />
      </div>
    )
  }

  if (!client || !id) return null

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            {client.companyName || client.clientName || 'Client'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">Read-only view — open Edit to change this record.</p>
        </div>
        {role && canUseSalesPipeline(role) ? (
          <Button to={`/clients/${id}/edit`} variant="primary">
            Edit client
          </Button>
        ) : null}
      </div>

      <EntityShareToolbar kind="client" record={client} client={client} printRootRef={printDetailRef} />
      <div ref={printDetailRef} className="crm-print-root" data-crm-print-root>
        <ClientDetailView client={client} />
      </div>
      {isApiMode() ? (
        <div className="no-print">
          <ClientContactIdentifiersCard clientId={id} canEdit={Boolean(role && canUseSalesPipeline(role))} />
        </div>
      ) : null}
    </div>
  )
}
