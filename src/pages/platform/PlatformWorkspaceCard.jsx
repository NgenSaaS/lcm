import { useCallback, useEffect, useId, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import {
  apiCreatePlatformWorkspace,
  apiGetPlatformWorkspace,
  apiJoinPlatformWorkspace,
} from '../../services/crmApi'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'

function errorMessage(e, fallback) {
  return e?.response?.data?.detail || e?.message || fallback
}

/**
 * The platform's own CRM workspace. Creating (or joining) it moves this platform admin account
 * into it as super admin — same e-mail and password — so signing in on the main domain opens the
 * full CRM menu (every module on) next to the Platform console.
 */
export function PlatformWorkspaceCard({ onCreated }) {
  const id = useId()
  const navigate = useNavigate()
  const restore = useAppStore((s) => s.restoreSessionFromCookie)
  const [state, setState] = useState({ loading: true, workspace: null, member: false })
  const [slug, setSlug] = useState('ngensaas')
  const [name, setName] = useState('NgenSaaS')
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState(null)

  const load = useCallback(async () => {
    try {
      const data = await apiGetPlatformWorkspace()
      setState({ loading: false, workspace: data?.workspace || null, member: Boolean(data?.youAreMember) })
    } catch {
      setState({ loading: false, workspace: null, member: false, error: true })
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function openCrm() {
    await restore()
    navigate('/dashboard')
  }

  async function create(event) {
    event.preventDefault()
    setBusy(true)
    try {
      const result = await apiCreatePlatformWorkspace({ slug: slug.trim().toLowerCase(), name: name.trim() })
      setCreated(result)
      setState({ loading: false, workspace: result.workspace, member: Boolean(result.attached) })
      toast.success('Platform workspace created')
      await onCreated?.()
      if (result.attached) await openCrm()
    } catch (e) {
      toast.error(errorMessage(e, 'Could not create the platform workspace'))
    } finally {
      setBusy(false)
    }
  }

  async function join() {
    setBusy(true)
    try {
      await apiJoinPlatformWorkspace()
      toast.success('Your account is now in the platform workspace')
      await openCrm()
    } catch (e) {
      toast.error(errorMessage(e, 'Could not join the platform workspace'))
    } finally {
      setBusy(false)
    }
  }

  if (state.loading || state.error) return null
  const ws = state.workspace

  return (
    <div data-testid="platform-workspace-card">
      <Card
        title="Platform workspace"
        subtitle="Your own CRM workspace. Your account is its super admin and every module is on."
      >
        {ws ? (
          <div className="space-y-3 text-sm">
            <p>
              <span className="font-medium">{ws.name}</span>{' '}
              <span className="text-[var(--lcm-text-muted)]">({ws.slug})</span>
            </p>
            {state.member ? (
              <div className="flex flex-wrap items-center gap-3">
                <p>Your account belongs to it: the full CRM menu is in the sidebar, next to Platform.</p>
                <Button type="button" variant="primary" onClick={() => void openCrm()} data-testid="platform-workspace-open">
                  Open CRM
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <p>
                  Join it with this account to get the full CRM menu here, with the same e-mail and password.
                </p>
                <Button type="button" variant="primary" disabled={busy} onClick={join} data-testid="platform-workspace-join">
                  {busy ? 'Joining…' : 'Join with my account'}
                </Button>
              </div>
            )}
            {created?.adminPassword ? (
              <div className="border border-amber-300 bg-amber-50 p-3 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">
                <p className="font-medium">Save this one-time password now — you will be asked to change it.</p>
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                  <dt>E-mail</dt>
                  <dd className="font-mono select-all">{created.adminEmail}</dd>
                  <dt>Password</dt>
                  <dd className="font-mono select-all" data-testid="platform-workspace-password">
                    {created.adminPassword}
                  </dd>
                </dl>
              </div>
            ) : null}
          </div>
        ) : (
          <form className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={create}>
            <div>
              <label htmlFor={`${id}-slug`} className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted)]">
                Workspace address
              </label>
              <Input id={`${id}-slug`} value={slug} onChange={(e) => setSlug(e.target.value)} required />
            </div>
            <div>
              <label htmlFor={`${id}-name`} className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted)]">
                Workspace name
              </label>
              <Input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <Button type="submit" disabled={busy || !slug.trim()}>
              {busy ? 'Creating…' : 'Create platform workspace'}
            </Button>
          </form>
        )}
      </Card>
    </div>
  )
}
