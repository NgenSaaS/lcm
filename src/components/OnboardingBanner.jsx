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
import { Alert } from './ui/Alert'

const STEPS = [
  { key: 'brandingDone', label: 'Set branding', href: '/settings' },
  { key: 'usersInvited', label: 'Invite teammates', href: '/users' },
  { key: 'brevoSenderDone', label: 'Set up the e-mail sender', href: '/settings' },
  { key: 'clientsImported', label: 'Add or import clients', href: '/clients' },
  { key: 'firstEnquiry', label: 'Create first enquiry', href: '/enquiries/new' },
  { key: 'firstQuote', label: 'Create first quotation', href: '/quotations/new' },
]

/** Light banner for tenant admins until onboarding checklist is complete. */
/**
 * @param {{ onVisibleChange?: (visible: boolean) => void }} props
 *   reports whether the banner is on screen, so other banners can wait their turn.
 */
export function OnboardingBanner({ onVisibleChange } = {}) {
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
        if (!cancelled) setState({ complete: true }) // unknown → treat as nothing to show
      }
    })()
    return () => {
      cancelled = true
    }
  }, [canEdit, dismissed, isPlatformAdmin])

  const eligible = isApiMode() && canEdit && !dismissed && !isPlatformAdmin
  // null while we do not know yet (still loading); then true / false.
  const visible = !eligible ? false : state == null ? null : !state.complete
  useEffect(() => {
    if (visible !== null) onVisibleChange?.(visible)
  }, [visible, onVisibleChange])

  if (!visible) return null

  const pending = STEPS.filter((s) => !state[s.key])

  return (
    <Alert
      variant="info"
      className="mb-4"
      title="Finish workspace setup"
      onDismiss={() => {
        setDismissed(true)
        void apiPatchOnboarding({}).catch(() => {})
      }}
    >
      <ul className="list-inside list-disc text-xs">
        {pending.slice(0, 4).map((s) => (
          <li key={s.key}>
            <Link className="cursor-pointer underline" to={s.href}>
              {s.label}
            </Link>
          </li>
        ))}
      </ul>
    </Alert>
  )
}
