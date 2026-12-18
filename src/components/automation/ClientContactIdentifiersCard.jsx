import { useId, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Alert } from '../ui/Alert'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Skeleton } from '../ui/Skeleton'
import {
  apiAddClientIdentifier,
  apiListClientIdentifiers,
  apiRemoveClientIdentifier,
} from '../../services/automationApi'
import { apiErrorMessage } from '../../pages/automation/automationShared'

const KIND_LABEL = { email: 'E-mail', phone: 'Phone / SMS', whatsapp: 'WhatsApp' }

/**
 * The e-mail addresses and phone numbers this client writes from. Only messages from these
 * identifiers become enquiry drafts — the sender's display name is never trusted.
 */
export function ClientContactIdentifiersCard({ clientId, canEdit }) {
  const queryClient = useQueryClient()
  const key = ['automation', 'client-identifiers', clientId]
  const { data, isLoading, error } = useQuery({
    queryKey: key,
    queryFn: () => apiListClientIdentifiers(clientId),
    enabled: Boolean(clientId),
  })
  const [kind, setKind] = useState('email')
  const [identifier, setIdentifier] = useState('')
  const [contactName, setContactName] = useState('')
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(null)
  const id = useId()

  async function add(e) {
    e.preventDefault()
    if (!identifier.trim()) return
    setBusy(true)
    try {
      await apiAddClientIdentifier(clientId, {
        kind,
        identifier: identifier.trim(),
        contactName: contactName.trim() || undefined,
      })
      setIdentifier('')
      setContactName('')
      toast.success('Contact added — messages from it can now create enquiry drafts')
      await queryClient.invalidateQueries({ queryKey: key })
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Could not add this contact'))
    } finally {
      setBusy(false)
    }
  }

  const items = (data?.items || []).filter((x) => x.active !== false)

  return (
    <Card
      title="Contacts for automatic enquiries"
      subtitle="Messages from these e-mail addresses and numbers to your verified channels become enquiry drafts for review. Anyone else is ignored."
    >
      {isLoading ? (
        <Skeleton className="h-16 w-full" />
      ) : error ? (
        <Alert variant="danger">{apiErrorMessage(error)}</Alert>
      ) : items.length ? (
        <ul className="mb-4 divide-y divide-[var(--lcm-border)] text-sm">
          {items.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="w-24 shrink-0 text-xs font-semibold uppercase text-[var(--lcm-text-muted)]">
                {KIND_LABEL[x.kind] || x.kind}
              </span>
              <span className="min-w-0 flex-1 truncate font-medium">{x.identifier}</span>
              {x.contactName ? <span className="text-[var(--lcm-text-muted)]">{x.contactName}</span> : null}
              {x.source && x.source !== 'manual' ? <Badge>{x.source}</Badge> : null}
              {canEdit ? (
                <Button variant="ghost" className="!py-1" onClick={() => setRemoving(x)} aria-label={`Remove ${x.identifier}`}>
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-4 text-sm text-[var(--lcm-text-muted)]">
          No contacts registered — messages from this client will not create drafts yet.
        </p>
      )}

      {canEdit ? (
        <form onSubmit={add} className="grid gap-2 sm:grid-cols-[9rem_1fr_1fr_auto] sm:items-end">
          <div>
            <label htmlFor={`${id}-k`} className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted)]">
              Type
            </label>
            <Select id={`${id}-k`} value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="email">E-mail</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="phone">Phone / SMS</option>
            </Select>
          </div>
          <div>
            <label htmlFor={`${id}-i`} className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted)]">
              {kind === 'email' ? 'E-mail address' : 'Number with country code'}
            </label>
            <Input
              id={`${id}-i`}
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              inputMode={kind === 'email' ? 'email' : 'tel'}
              required
            />
          </div>
          <div>
            <label htmlFor={`${id}-n`} className="mb-1 block text-xs font-semibold text-[var(--lcm-text-muted)]">
              Contact name (optional)
            </label>
            <Input id={`${id}-n`} value={contactName} onChange={(e) => setContactName(e.target.value)} />
          </div>
          <Button type="submit" variant="outline" disabled={busy || !identifier.trim()}>
            Add contact
          </Button>
        </form>
      ) : null}

      <ConfirmDialog
        open={Boolean(removing)}
        title="Remove contact?"
        message={removing ? `Messages from ${removing.identifier} will no longer create enquiry drafts.` : ''}
        confirmLabel="Remove"
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          try {
            await apiRemoveClientIdentifier(clientId, removing.id)
            toast.success('Contact removed')
            await queryClient.invalidateQueries({ queryKey: key })
          } catch (err) {
            toast.error(apiErrorMessage(err))
          } finally {
            setRemoving(null)
          }
        }}
      />
    </Card>
  )
}
