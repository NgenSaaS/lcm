import { useId, useState } from 'react'
import { Link } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Alert } from '../../components/ui/Alert'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { Select } from '../../components/ui/Select'
import { Skeleton } from '../../components/ui/Skeleton'
import { isApiMode } from '../../services/apiMode'
import {
  apiChannelHistory,
  apiMyChannels,
  apiRegisterChannel,
  apiRestartVerification,
  apiSetChannelActive,
  apiTeamChannels,
} from '../../services/automationApi'
import { useEffectiveRole } from '../../hooks/useEffectiveRole'
import { useIsSuperUser } from '../../hooks/useIsSuperUser'
import { CHANNEL_LABELS, apiErrorMessage, formatWhen, isAutomationManager } from './automationShared'

const PLACEHOLDER = {
  email: 'you@yourcompany.com',
  whatsapp: '+91 98765 43210',
  sms: '+91 98765 43210',
}

function channelState(c) {
  if (!c.active) return { label: 'Inactive', tone: 'neutral' }
  if (c.verificationStatus === 'verified' && c.monitoringEnabled) return { label: 'Monitoring', tone: 'green' }
  if (c.verificationStatus === 'verified') return { label: 'Verified', tone: 'blue' }
  if (c.verificationStatus === 'failed') return { label: 'Verification failed', tone: 'red' }
  return { label: 'Awaiting verification', tone: 'yellow' }
}

function VerificationBox({ verification }) {
  if (!verification) return null
  return (
    <Alert variant="warning" title={`Verification code ${verification.code}`} role="status">
      <p>{verification.instructions}</p>
      <p className="mt-1 text-xs">
        The code is valid for {verification.expiresInMinutes} minutes. {verification.why}
      </p>
    </Alert>
  )
}

function RegisterForm({ onRegistered }) {
  const [channel, setChannel] = useState('email')
  const [identifier, setIdentifier] = useState('')
  const [busy, setBusy] = useState(false)
  const id = useId()
  async function submit(e) {
    e.preventDefault()
    if (!identifier.trim()) return
    setBusy(true)
    try {
      const res = await apiRegisterChannel({ channel, identifier: identifier.trim() })
      setIdentifier('')
      onRegistered(res)
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Could not register this channel'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
      <div>
        <label htmlFor={`${id}-ch`} className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted)]">
          Channel
        </label>
        <Select id={`${id}-ch`} value={channel} onChange={(e) => setChannel(e.target.value)}>
          <option value="email">E-mail</option>
          <option value="whatsapp">WhatsApp Business</option>
          <option value="sms">SMS number</option>
        </Select>
      </div>
      <div>
        <label htmlFor={`${id}-id`} className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted)]">
          {channel === 'email' ? 'Official e-mail address' : 'Official number (with country code)'}
        </label>
        <Input
          id={`${id}-id`}
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          placeholder={PLACEHOLDER[channel]}
          inputMode={channel === 'email' ? 'email' : 'tel'}
          autoComplete="off"
          required
        />
      </div>
      <Button type="submit" disabled={busy || !identifier.trim()}>
        {busy ? 'Registering…' : 'Register'}
      </Button>
    </form>
  )
}

function HistoryDialog({ channel, onClose }) {
  const { data, isLoading } = useQuery({
    queryKey: ['automation', 'channel-history', channel?.id],
    queryFn: () => apiChannelHistory(channel.id),
    enabled: Boolean(channel),
  })
  return (
    <Modal open={Boolean(channel)} title={channel ? `History · ${channel.identifier}` : ''} onClose={onClose}>
      {isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : data?.items?.length ? (
        <ol className="space-y-2 text-sm">
          {data.items.map((h, i) => (
            <li key={`${h.at}-${i}`} className="border-l-2 border-[var(--lcm-border)] pl-3">
              <span className="font-medium">{h.action.replace(/_/g, ' ')}</span>
              <span className="block text-xs text-[var(--lcm-text-muted)]">
                {h.actorName || 'System'} · {formatWhen(h.at)}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-[var(--lcm-text-muted)]">No history yet.</p>
      )}
    </Modal>
  )
}

function ChannelTable({ items, mine, onChanged, onHistory, codes }) {
  const [busyId, setBusyId] = useState(null)
  async function act(c, fn, success) {
    setBusyId(c.id)
    try {
      const res = await fn()
      toast.success(success)
      onChanged(c.id, res)
    } catch (err) {
      toast.error(apiErrorMessage(err))
    } finally {
      setBusyId(null)
    }
  }
  if (!items.length) {
    return <p className="text-sm text-[var(--lcm-text-muted)]">No channels registered yet.</p>
  }
  return (
    <ul className="divide-y divide-[var(--lcm-border)]">
      {items.map((c) => {
        const st = channelState(c)
        const pending = c.active && c.verificationStatus !== 'verified'
        return (
          <li key={c.id} className="space-y-2 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-24 shrink-0 text-xs font-semibold uppercase text-[var(--lcm-text-muted)]">
                {CHANNEL_LABELS[c.channel] || c.channel}
              </span>
              <span className="min-w-0 flex-1 truncate font-medium">{c.identifier}</span>
              {!mine && c.userName ? <span className="text-sm text-[var(--lcm-text-muted)]">{c.userName}</span> : null}
              <Badge tone={st.tone}>{st.label}</Badge>
            </div>
            {mine ? <VerificationBox verification={codes[c.id]} /> : null}
            <div className="flex flex-wrap gap-2 text-xs text-[var(--lcm-text-muted)]">
              <span>
                {c.verifiedAt ? `Verified ${formatWhen(c.verifiedAt)}` : `Added ${formatWhen(c.createdAt)}`}
              </span>
              <span className="ml-auto flex flex-wrap gap-2">
                {mine && pending ? (
                  <Button
                    variant="outline"
                    className="!py-1"
                    disabled={busyId === c.id}
                    onClick={() => act(c, () => apiRestartVerification(c.id), 'New verification code issued')}
                  >
                    {codes[c.id] ? 'New code' : 'Verify'}
                  </Button>
                ) : null}
                {mine ? (
                  <Button
                    variant={c.active ? 'ghost' : 'neutral'}
                    className="!py-1"
                    disabled={busyId === c.id}
                    onClick={() =>
                      act(
                        c,
                        () => apiSetChannelActive(c.id, !c.active),
                        c.active ? 'Channel deactivated — messages to it are ignored' : 'Channel reactivated',
                      )
                    }
                  >
                    {c.active ? 'Deactivate' : 'Reactivate'}
                  </Button>
                ) : null}
                <Button variant="ghost" className="!py-1" onClick={() => onHistory(c)}>
                  History
                </Button>
              </span>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/**
 * Sales channel registration. A channel is only monitored after the sales member proves they
 * receive its messages (inbound verification code). Unregistered or unverified recipients are
 * never processed.
 */
export function SalesChannelsPage() {
  const queryClient = useQueryClient()
  const role = useEffectiveRole()
  const isSuperUser = useIsSuperUser()
  const manager = isAutomationManager(role, isSuperUser)
  const api = isApiMode()
  const [codes, setCodes] = useState({})
  const [historyFor, setHistoryFor] = useState(null)

  const mine = useQuery({ queryKey: ['automation', 'my-channels'], queryFn: apiMyChannels, enabled: api, refetchInterval: 30_000 })
  const team = useQuery({ queryKey: ['automation', 'team-channels'], queryFn: () => apiTeamChannels(), enabled: api && manager })

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['automation', 'my-channels'] })
    if (manager) void queryClient.invalidateQueries({ queryKey: ['automation', 'team-channels'] })
  }

  if (!api) {
    return (
      <Alert variant="info" title="Channels need the CRM server">
        Channel registration is not available in local demo mode.
      </Alert>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[var(--lcm-text)]">My sales channels</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--lcm-text-muted)]">
          Register the official e-mail address, WhatsApp Business number and SMS number your clients write to. Once
          verified, enquiries from your registered clients on these channels appear in your{' '}
          <Link to="/automation/inbox" className="font-semibold text-[var(--lcm-primary)] underline">
            enquiry inbox
          </Link>
          . Messages from unknown senders are never turned into enquiries.
        </p>
      </div>

      <Card title="Register a channel" subtitle="Use your work identifiers only. Each identifier can belong to one person.">
        <RegisterForm
          onRegistered={(res) => {
            setCodes((c) => ({ ...c, [res.id]: res.verification }))
            toast.success('Channel registered — send the verification code to finish')
            refresh()
          }}
        />
      </Card>

      <Card title="Your channels">
        {mine.isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : mine.error ? (
          <Alert variant="danger">{apiErrorMessage(mine.error)}</Alert>
        ) : (
          <ChannelTable
            items={mine.data?.items || []}
            mine
            codes={codes}
            onHistory={setHistoryFor}
            onChanged={(id, res) => {
              if (res?.verification) setCodes((c) => ({ ...c, [id]: res.verification }))
              refresh()
            }}
          />
        )}
      </Card>

      {manager ? (
        <Card title="Team channels" subtitle="Every registered channel in your workspace.">
          {team.isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : team.error ? (
            <Alert variant="danger">{apiErrorMessage(team.error)}</Alert>
          ) : (
            <ChannelTable items={team.data?.items || []} codes={{}} onHistory={setHistoryFor} onChanged={refresh} />
          )}
        </Card>
      ) : null}

      <HistoryDialog channel={historyFor} onClose={() => setHistoryFor(null)} />
    </div>
  )
}
