import { useState } from 'react'
import { apiClient } from '../services/apiClient'
import { isApiMode } from '../services/apiMode'
import { useEffectiveRole } from '../hooks/useEffectiveRole'
import { useIsSuperUser } from '../hooks/useIsSuperUser'
import { canEditSettings } from '../utils/permissions'
import { Button } from './ui/Button'
import { Input } from './ui/Input'
import { Alert } from './ui/Alert'

const DISMISS_KEY = 'lcm_nps_dismissed_quarter'

export function NpsBanner() {
  const role = useEffectiveRole()
  const isSuper = useIsSuperUser()
  const can = canEditSettings(role, isSuper)
  const [score, setScore] = useState(8)
  const [open, setOpen] = useState(() => {
    if (!isApiMode() || typeof localStorage === 'undefined') return false
    return localStorage.getItem(DISMISS_KEY) !== quarterKey()
  })
  const [sent, setSent] = useState(false)

  if (!isApiMode() || !can || !open || sent) return null

  return (
    <Alert
      variant="warning"
      className="mb-4"
      title="How likely are you to recommend this workspace? (0–10)"
      onDismiss={() => {
        localStorage.setItem(DISMISS_KEY, quarterKey())
        setOpen(false)
      }}
    >
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Input
          type="number"
          min={0}
          max={10}
          className="w-20"
          value={score}
          onChange={(e) => setScore(Number(e.target.value))}
        />
        <Button
          type="button"
          variant="primary"
          onClick={() => {
            void (async () => {
              try {
                await apiClient.post('/api/app/nps', { score })
                setSent(true)
                localStorage.setItem(DISMISS_KEY, quarterKey())
              } catch {
                /* ignore */
              }
            })()
          }}
        >
          Submit
        </Button>
      </div>
    </Alert>
  )
}

function quarterKey() {
  const d = new Date()
  return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`
}
