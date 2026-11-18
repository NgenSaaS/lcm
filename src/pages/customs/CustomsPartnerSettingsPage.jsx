import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { apiGetCustomsPartnerSettings, apiPutCustomsPartnerSettings } from '../../services/crmApi'
import { isApiMode } from '../../services/apiMode'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Skeleton } from '../../components/ui/Skeleton'
import { toast } from 'sonner'

export function CustomsPartnerSettingsPage() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    provider: 'manual',
    enabled: true,
    handoffUrl: '',
    portalUrlTemplate: '',
    webhookSecret: '',
    webhookSecretConfigured: false,
  })

  useEffect(() => {
    if (!isApiMode()) {
      setLoading(false)
      return
    }
    void (async () => {
      try {
        const data = await apiGetCustomsPartnerSettings()
        setForm((f) => ({
          ...f,
          provider: data.provider || 'manual',
          enabled: data.enabled !== false,
          handoffUrl: data.handoffUrl || '',
          portalUrlTemplate: data.portalUrlTemplate || '',
          webhookSecretConfigured: Boolean(data.webhookSecretConfigured),
          webhookSecret: '',
        }))
      } catch (e) {
        toast.error(e?.response?.data?.detail || 'Could not load settings')
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  if (!isApiMode()) {
    return <p className="text-sm text-slate-500">Not available in the offline demo.</p>
  }

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs text-slate-500">
          <Link to="/customs" className="text-[var(--lcm-primary)] hover:underline">
            Customs jobs
          </Link>
        </p>
        <h1 className="mt-1 text-xl font-bold text-slate-900 dark:text-white">Customs partner settings</h1>
        <p className="mt-1 text-sm text-slate-500">
          Configure CHA / customs SaaS handoff. LCM does not store ICEGATE login credentials.
        </p>
      </div>

      <Card title="How you work with your customs broker" subtitle="By hand, or automatically through a link your broker provides" accent="from-slate-700 to-blue-900">
        <div className="space-y-3 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
            />
            Enabled
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-500">Provider</span>
            <Select
              value={form.provider}
              onChange={(e) => setForm((f) => ({ ...f, provider: e.target.value }))}
            >
              <option value="manual">manual</option>
              <option value="generic_webhook">generic_webhook</option>
            </Select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-500">Handoff URL</span>
            <Input
              value={form.handoffUrl}
              onChange={(e) => setForm((f) => ({ ...f, handoffUrl: e.target.value }))}
              placeholder="https://partner.example/lcm/customs-handoff"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-500">
              Portal URL template
            </span>
            <Input
              value={form.portalUrlTemplate}
              onChange={(e) => setForm((f) => ({ ...f, portalUrlTemplate: e.target.value }))}
              placeholder="https://partner.example/jobs/{jobId}"
            />
            <span className="mt-1 block text-xs text-slate-400">
              Tokens: {'{jobId}'}, {'{partnerJobId}'}, {'{icegateRef}'}
            </span>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-500">
              Webhook signing secret {form.webhookSecretConfigured ? '(configured)' : ''}
            </span>
            <Input
              type="password"
              value={form.webhookSecret}
              onChange={(e) => setForm((f) => ({ ...f, webhookSecret: e.target.value }))}
              placeholder={form.webhookSecretConfigured ? 'Leave blank to keep' : 'Shared HMAC secret'}
              autoComplete="new-password"
            />
          </label>
          <p className="text-xs text-slate-500">
            Partner status callbacks:{' '}
            <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">
              POST /api/integrations/customs/webhooks/{'{provider}'}
            </code>
          </p>
          <Button
            type="button"
            variant="primary"
            disabled={saving}
            onClick={() => {
              void (async () => {
                setSaving(true)
                try {
                  const body = {
                    provider: form.provider,
                    enabled: form.enabled,
                    handoffUrl: form.handoffUrl,
                    portalUrlTemplate: form.portalUrlTemplate,
                  }
                  if (form.webhookSecret.trim()) body.webhookSecret = form.webhookSecret.trim()
                  const data = await apiPutCustomsPartnerSettings(body)
                  setForm((f) => ({
                    ...f,
                    provider: data.provider,
                    enabled: data.enabled,
                    handoffUrl: data.handoffUrl || '',
                    portalUrlTemplate: data.portalUrlTemplate || '',
                    webhookSecretConfigured: Boolean(data.webhookSecretConfigured),
                    webhookSecret: '',
                  }))
                  toast.success('Settings saved')
                } catch (e) {
                  toast.error(e?.response?.data?.detail || 'Save failed')
                } finally {
                  setSaving(false)
                }
              })()
            }}
          >
            Save settings
          </Button>
        </div>
      </Card>
    </div>
  )
}
