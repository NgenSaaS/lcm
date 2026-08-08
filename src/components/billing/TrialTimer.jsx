import { useMutation, useQuery } from '@tanstack/react-query'
import { apiClient } from '../../services/apiClient'
import { isDemoMode, isStagingSoftHide } from '../../utils/demoMode'
import { useAppStore } from '../../store/useAppStore'
import { selectIsPlatformAdmin } from '../../utils/authSession'
import { toast } from 'sonner'

function formatRemaining(ms) {
  if (ms <= 0) return 'Ended'
  const totalMin = Math.floor(ms / 60000)
  const days = Math.floor(totalMin / (60 * 24))
  const hours = Math.floor((totalMin % (60 * 24)) / 60)
  const mins = totalMin % 60
  if (days > 1) return `${days}d ${hours}h`
  if (days === 1) return `1d ${hours}h`
  if (hours >= 1) return `${hours}h ${mins}m`
  return `${Math.max(1, mins)}m`
}

export function TrialTimer() {
  const demo = isDemoMode()
  const softHide = isStagingSoftHide()
  const isPlatformAdmin = useAppStore(selectIsPlatformAdmin)
  const { data } = useQuery({
    queryKey: ['billing', 'subscription'],
    queryFn: async () => {
      const { data: body } = await apiClient.get('/api/billing/subscription')
      return body?.subscription ?? null
    },
    enabled: !isPlatformAdmin,
    staleTime: 60_000,
    refetchInterval: softHide ? false : 60_000,
    retry: false,
  })

  const checkout = useMutation({
    mutationFn: async () => {
      const { data: body } = await apiClient.post('/api/billing/checkout', {
        planCode: data?.planCode || 'starter',
      })
      return body?.url
    },
    onSuccess: (url) => {
      if (url) window.location.assign(url)
    },
    onError: (e) => {
      const d = e?.response?.data?.detail
      const status = e?.response?.status
      toast.error(
        status === 501
          ? 'Billing checkout is not available in this environment'
          : typeof d === 'string'
            ? d
            : e?.message || 'Checkout failed',
      )
    },
  })

  if (isPlatformAdmin || !data) return null
  const mode = data.mode || 'production'
  const expiresAt = data.expiresAt || data.trialEndsAt
  if (!expiresAt) return null
  if (mode === 'production' && data.status === 'active') return null

  const end = new Date(expiresAt).getTime()
  if (Number.isNaN(end)) return null
  const ms = end - Date.now()
  const hoursLeft = ms / 3_600_000
  let tone = 'border-[var(--lcm-border)] text-[var(--lcm-header-text-muted)]'
  if (hoursLeft <= 24) tone = 'border-[var(--lcm-danger,#dc2626)] text-[var(--lcm-danger,#dc2626)]'
  else if (hoursLeft <= 48) tone = 'border-amber-500 text-amber-600'
  else if (hoursLeft <= 24 * 7) tone = 'border-amber-400 text-amber-600'

  const label =
    mode === 'audit' ? 'Audit ends' : mode === 'sandbox' ? 'Trial ends' : 'Trial ends'

  // Stakeholder / focus-group: compact chip only — no Upgrade CTA (checkout stubs 501).
  if (demo || softHide) {
    return (
      <div
        className={`border bg-[var(--lcm-table-header)] px-2 py-0.5 ${tone}`}
        aria-live="polite"
        title={`${label} ${formatRemaining(ms)}`}
      >
        <span className="font-mono text-[10px] font-semibold uppercase tracking-wide">
          {label} {formatRemaining(ms)}
        </span>
      </div>
    )
  }

  return (
    <div
      className={`flex items-center gap-2 border bg-[var(--lcm-table-header)] px-2 py-1 ${tone}`}
      aria-live="polite"
    >
      <span className="font-mono text-[10px] font-semibold uppercase tracking-wide">
        {label} {formatRemaining(ms)}
      </span>
      {ms > 0 ? (
        <button
          type="button"
          className="text-[10px] font-bold uppercase tracking-wide text-[var(--lcm-primary)] underline-offset-2 hover:underline disabled:opacity-50"
          disabled={checkout.isPending}
          onClick={() => checkout.mutate()}
        >
          Upgrade
        </button>
      ) : (
        <button
          type="button"
          className="text-[10px] font-bold uppercase tracking-wide text-[var(--lcm-primary)] underline-offset-2 hover:underline disabled:opacity-50"
          disabled={checkout.isPending}
          onClick={() => checkout.mutate()}
        >
          Reactivate
        </button>
      )}
    </div>
  )
}
