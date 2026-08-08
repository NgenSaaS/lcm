import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { apiGetOnboarding, apiPatchOnboarding } from '../services/crmApi'
import { isApiMode } from '../services/apiMode'
import { useEffectiveRole } from '../hooks/useEffectiveRole'
import { useIsSuperUser } from '../hooks/useIsSuperUser'
import { canEditSettings } from '../utils/permissions'
import { useAppStore } from '../store/useAppStore'
import { selectIsPlatformAdmin } from '../utils/authSession'
import { Button } from './ui/Button'

const STEPS = [
  { key: 'brandingDone', label: 'Set branding', href: '/settings' },
  { key: 'usersInvited', label: 'Invite teammates', href: '/users' },
  { key: 'brevoSenderDone', label: 'Configure Brevo sender', href: '/settings' },
  { key: 'clientsImported', label: 'Add or import clients', href: '/clients' },
  { key: 'firstEnquiry', label: 'Create first enquiry', href: '/enquiries/new' },
  { key: 'firstQuote', label: 'Create first quotation', href: '/quotations/new' },
]

/** Light banner for tenant admins until onboarding checklist is complete. */
export function OnboardingBanner() {
  const role = useEffectiveRole()
  const isSuperUser = useIsSuperUser()
  const isPlatformAdmin = useAppStore(selectIsPlatformAdmin)
  const canEdit = canEditSettings(role, isSuperUser)
  const [state, setState] = useState(null)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    if (!isApiMode() || !canEdit || dismissed || isPlatformAdmin) return
    let cancelled = false
    void (async () => {
      try {
        const data = await apiGetOnboarding()
        if (!cancelled) setState(data)
      } catch {
        if (!cancelled) setState(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [canEdit, dismissed, isPlatformAdmin])

  if (!isApiMode() || !canEdit || dismissed || isPlatformAdmin || !state || state.complete) return null

  const pending = STEPS.filter((s) => !state[s.key])

  return (
    <div className="mb-4 border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-950 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-100">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-semibold">Finish workspace setup</p>
          <ul className="mt-1 list-inside list-disc text-xs opacity-90">
            {pending.slice(0, 4).map((s) => (
              <li key={s.key}>
                <Link className="underline" to={s.href}>
                  {s.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="ghost"
            className="text-xs"
            onClick={() => {
              setDismissed(true)
              void apiPatchOnboarding({}).catch(() => {})
            }}
          >
            Dismiss
          </Button>
        </div>
      </div>
    </div>
  )
}
