import { useEffect, useState } from 'react'
import { apiClient } from '../../services/apiClient'
import { isApiMode } from '../../services/apiMode'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { toast } from 'sonner'

/** P3 email-to-enquiry draft review queue. */
export function SettingsEnquiryDrafts({ readOnly }) {
  const [items, setItems] = useState([])
  const [clientId, setClientId] = useState('')

  async function load() {
    if (!isApiMode()) return
    try {
      const { data } = await apiClient.get('/api/app/enquiry-drafts')
      setItems(Array.isArray(data?.items) ? data.items : [])
    } catch {
      setItems([])
    }
  }

  useEffect(() => {
    void load()
  }, [])

  if (!isApiMode()) return null

  return (
    <Card title="Email enquiry drafts" subtitle="Review inbound email before creating enquiries">
      {items.length === 0 ? (
        <p className="text-sm text-slate-500">No pending drafts.</p>
      ) : (
        <ul className="space-y-3 text-sm">
          {items.map((d) => (
            <li key={d.id} className="border-t border-slate-100 pt-3 dark:border-slate-800">
              <p className="font-mono text-xs">{d.id}</p>
              <p className="mt-1 text-slate-600 dark:text-slate-300">
                {d.proposed?.subject || '—'} · {d.proposed?.fromEmail || ''}
              </p>
              {!readOnly ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Input
                    placeholder="Client id to attach"
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    className="max-w-xs"
                  />
                  <Button
                    type="button"
                    variant="primary"
                    onClick={() => {
                      void (async () => {
                        try {
                          await apiClient.post(`/api/app/enquiry-drafts/${d.id}/accept`, {
                            clientId,
                          })
                          toast.success('Draft accepted')
                          await load()
                        } catch (e) {
                          toast.error(e?.response?.data?.detail || 'Accept failed')
                        }
                      })()
                    }}
                  >
                    Accept
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      void apiClient.post(`/api/app/enquiry-drafts/${d.id}/reject`).then(load)
                    }}
                  >
                    Reject
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
