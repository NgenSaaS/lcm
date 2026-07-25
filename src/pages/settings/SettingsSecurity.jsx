import { useEffect, useState } from 'react'
import { apiClient } from '../../services/apiClient'
import { isApiMode } from '../../services/apiMode'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { toast } from 'sonner'

export function SettingsSecurity({ readOnly }) {
  const [mfaEnabled, setMfaEnabled] = useState(false)
  const [enroll, setEnroll] = useState(null)
  const [code, setCode] = useState('')
  const [sessions, setSessions] = useState([])

  async function refresh() {
    if (!isApiMode()) return
    try {
      const { data: st } = await apiClient.get('/api/auth/mfa/status')
      setMfaEnabled(Boolean(st?.enabled))
      const { data: sess } = await apiClient.get('/api/auth/sessions')
      setSessions(Array.isArray(sess?.items) ? sess.items : [])
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    void refresh()
  }, [])

  if (!isApiMode()) return null

  return (
    <Card title="Security" subtitle="MFA and active sessions" accent="from-slate-700 to-slate-900">
      <div className="space-y-4 text-sm">
        <p>
          MFA:{' '}
          <span className="font-semibold">{mfaEnabled ? 'Enabled' : 'Disabled'}</span>
        </p>
        {!readOnly && !mfaEnabled ? (
          <div className="space-y-2">
            {!enroll ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  void (async () => {
                    try {
                      const { data } = await apiClient.post('/api/auth/mfa/enroll')
                      setEnroll(data)
                    } catch (e) {
                      toast.error(e?.response?.data?.detail || 'Enroll failed')
                    }
                  })()
                }}
              >
                Set up MFA
              </Button>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-slate-500 break-all">Secret: {enroll.secret}</p>
                <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="6-digit code" />
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => {
                    void (async () => {
                      try {
                        await apiClient.post('/api/auth/mfa/confirm', { code })
                        toast.success('MFA enabled')
                        setEnroll(null)
                        setCode('')
                        await refresh()
                      } catch (e) {
                        toast.error(e?.response?.data?.detail || 'Confirm failed')
                      }
                    })()
                  }}
                >
                  Confirm MFA
                </Button>
              </div>
            )}
          </div>
        ) : null}
        {!readOnly && mfaEnabled ? (
          <div className="flex gap-2 items-end">
            <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code to disable" />
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                void (async () => {
                  try {
                    await apiClient.post('/api/auth/mfa/disable', { code })
                    toast.success('MFA disabled')
                    setCode('')
                    await refresh()
                  } catch (e) {
                    toast.error(e?.response?.data?.detail || 'Disable failed')
                  }
                })()
              }}
            >
              Disable MFA
            </Button>
          </div>
        ) : null}
        <div>
          <p className="mb-2 font-semibold">Sessions</p>
          <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
            {sessions.length === 0 ? <li>No tracked sessions</li> : null}
            {sessions.map((s) => (
              <li key={s.id} className="flex justify-between gap-2 border-t border-slate-100 py-1 dark:border-slate-800">
                <span>
                  {s.ip || '—'} · {s.createdAt ? new Date(s.createdAt).toLocaleString() : ''}
                </span>
                {!readOnly ? (
                  <button
                    type="button"
                    className="underline"
                    onClick={() => {
                      void apiClient.delete(`/api/auth/sessions/${s.id}`).then(refresh)
                    }}
                  >
                    Revoke
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Card>
  )
}
