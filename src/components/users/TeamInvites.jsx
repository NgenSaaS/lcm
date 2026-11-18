import { useId, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Alert } from '../ui/Alert'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { Input } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { Select } from '../ui/Select'
import { apiClient } from '../../services/apiClient'

const ROLES = [
  { value: 'sales', label: 'Sales' },
  { value: 'pricing', label: 'Pricing' },
  { value: 'boss', label: 'Management (boss)' },
  { value: 'admin', label: 'Admin' },
]

function detail(e, fallback) {
  const d = e?.response?.data?.detail
  return typeof d === 'string' ? d : e?.message || fallback
}

const KEY = ['team-invites']

/** "Invite by e-mail" button + dialog. The invitee sets their own password via the link. */
export function InviteTeammateButton() {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('sales')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const id = useId()

  function close() {
    setOpen(false)
    setResult(null)
    setEmail('')
    setRole('sales')
  }

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    try {
      const { data } = await apiClient.post('/api/app/invites', { email: email.trim(), role })
      setResult(data)
      if (data.emailSent) toast.success(`Invitation sent to ${data.email}`)
      void queryClient.invalidateQueries({ queryKey: KEY })
    } catch (err) {
      toast.error(detail(err, 'Could not create the invitation'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Invite by e-mail
      </Button>
      <Modal open={open} title="Invite a teammate" onClose={close}>
        {result ? (
          <div className="space-y-3">
            {result.emailSent ? (
              <Alert variant="success" title="Invitation sent">
                {result.email} will get an e-mail with a link to set their password. The link works once and
                expires in 7 days.
              </Alert>
            ) : (
              <Alert variant="warning" title="E-mail not sent">
                {result.emailError || 'E-mail is not configured.'} Send this link to {result.email} yourself:
              </Alert>
            )}
            <div>
              <label htmlFor={`${id}-link`} className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted)]">
                Invitation link
              </label>
              <div className="flex gap-2">
                <Input id={`${id}-link`} readOnly value={result.inviteUrl} onFocus={(e) => e.target.select()} />
                <Button
                  variant="neutral"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(result.inviteUrl)
                      toast.success('Link copied')
                    } catch {
                      toast.error('Copy failed — select the link and copy it')
                    }
                  }}
                >
                  Copy
                </Button>
              </div>
            </div>
            <div className="flex justify-end">
              <Button onClick={close}>Done</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <div>
              <label htmlFor={`${id}-email`} className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted)]">
                Work e-mail
              </label>
              <Input
                id={`${id}-email`}
                type="email"
                required
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor={`${id}-role`} className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted)]">
                Role
              </label>
              <Select id={`${id}-role`} value={role} onChange={(e) => setRole(e.target.value)}>
                {ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !email.trim()}>
                {busy ? 'Sending…' : 'Send invitation'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  )
}

/** Pending invitations with revoke. Renders nothing when there are none. */
export function PendingInvitesCard() {
  const queryClient = useQueryClient()
  const { data } = useQuery({
    queryKey: KEY,
    queryFn: async () => (await apiClient.get('/api/app/invites', { skipGlobalLoader: true })).data,
    retry: false,
  })
  const items = data?.items || []
  if (!items.length) return null
  return (
    <Card title="Pending invitations" subtitle="People who have not accepted yet.">
      <ul className="divide-y divide-[var(--lcm-border)] text-sm">
        {items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-2 py-2">
            <span className="min-w-0 flex-1 truncate font-medium">{i.email}</span>
            <Badge>{i.role}</Badge>
            {i.expired ? (
              <Badge tone="red">Expired</Badge>
            ) : (
              <span className="text-xs text-[var(--lcm-text-muted)]">
                expires {new Date(i.expiresAt).toLocaleDateString()}
              </span>
            )}
            <Button
              variant="ghost"
              className="!py-1"
              aria-label={`Revoke invitation for ${i.email}`}
              onClick={async () => {
                try {
                  await apiClient.delete(`/api/app/invites/${encodeURIComponent(i.id)}`)
                  toast.success('Invitation revoked')
                  void queryClient.invalidateQueries({ queryKey: KEY })
                } catch (err) {
                  toast.error(detail(err, 'Could not revoke'))
                }
              }}
            >
              Revoke
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  )
}
