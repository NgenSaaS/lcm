import { useEffect, useState } from 'react'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Textarea } from '../../components/ui/Textarea'
import { Button } from '../../components/ui/Button'
import { toast } from 'sonner'
import { isApiMode } from '../../services/apiMode'
import { apiGetCrmBranding, apiPutCrmBranding } from '../../services/crmApi'
import { useSettingsSection } from '../../components/settings/SettingsChanges'
import { useAppStore } from '../../store/useAppStore'
import { useEffectiveRole } from '../../hooks/useEffectiveRole'
import { useIsSuperUser } from '../../hooks/useIsSuperUser'
import { canEditSettings } from '../../utils/permissions'
import { normalizeAppBranding } from '../../services/appBranding'
import { AppBrandMark } from '../../components/branding/AppBrandMark'

export function SettingsApplicationBranding() {
  const role = useEffectiveRole()
  const isSuperUser = useIsSuperUser()
  const appBranding = useAppStore((s) => s.appBranding)
  const setAppBranding = useAppStore((s) => s.setAppBranding)
  const canEdit = canEditSettings(role, isSuperUser)

  const [loading, setLoading] = useState(isApiMode())
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState(() => normalizeAppBranding(appBranding))

  useEffect(() => {
    setForm(normalizeAppBranding(appBranding))
  }, [appBranding])

  useEffect(() => {
    if (!isApiMode()) {
      setLoading(false)
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const b = await apiGetCrmBranding()
        if (cancelled) return
        const normalized = normalizeAppBranding(b)
        setAppBranding(normalized)
        setForm(normalized)
      } catch {
        if (!cancelled) toast.error('Could not load application branding')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [setAppBranding])

  async function save() {
    if (!canEdit) {
      toast.error('Only admin or management can change branding')
      return false
    }
    const payload = normalizeAppBranding(form)
    if (isApiMode()) {
      setSaving(true)
      try {
        const saved = await apiPutCrmBranding({
          applicationName: payload.applicationName,
          applicationLogoUrl: payload.applicationLogoUrl,
          faviconUrl: payload.faviconUrl,
          companyLogoUrl: payload.companyLogoUrl,
          documentHeader: payload.documentHeader,
        })
        setAppBranding(normalizeAppBranding(saved))
        toast.success('Application branding saved')
        return true
      } catch (e) {
        const d = e?.response?.data?.detail
        toast.error(typeof d === 'string' ? d : e?.message || 'Save failed')
        return false
      } finally {
        setSaving(false)
      }
    }
    setAppBranding(payload)
    toast.success('Application branding saved on this device')
    return true
  }

  useSettingsSection('branding', {
    title: 'Application branding',
    order: 2,
    dirty:
      canEdit && !loading && JSON.stringify(normalizeAppBranding(form)) !== JSON.stringify(normalizeAppBranding(appBranding)),
    save,
    discard: () => setForm(normalizeAppBranding(appBranding)),
  })

  function field(id, label, hint, child) {
    return (
      <div>
        <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400" htmlFor={id}>
          {label}
        </label>
        {child}
        {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
      </div>
    )
  }

  return (
    <>
      <Card
        title="Application branding"
        subtitle="Name, logo, and favicon used in the app shell, browser tab, emails, and documents"
        accent="from-violet-500 to-slate-800"
      >
        {loading ? (
          <p className="text-sm text-slate-500">Loading…</p>
        ) : (
          <div className="space-y-4">
            <div className="rounded border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-900/50">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Preview</p>
              <AppBrandMark size="sidebar" />
            </div>
            {field(
              'app-name',
              'Application name',
              'Shown in sidebar, login, reports, and email headers when templates leave company name blank. Max ~60 characters.',
              <Input
                id="app-name"
                value={form.applicationName}
                disabled={!canEdit}
                onChange={(e) => setForm((f) => ({ ...f, applicationName: e.target.value }))}
                placeholder="Logistics CRM"
                maxLength={60}
              />,
            )}
            {field(
              'app-logo-url',
              'Application logo URL',
              'PNG, JPEG, WebP, or SVG. Sidebar ~40px tall; login up to 120px tall.',
              <Input
                id="app-logo-url"
                type="url"
                value={form.applicationLogoUrl}
                disabled={!canEdit}
                onChange={(e) => setForm((f) => ({ ...f, applicationLogoUrl: e.target.value }))}
                placeholder="https://cdn.example.com/logo.png"
              />,
            )}
            {field(
              'app-favicon-url',
              'Favicon URL',
              '32×32 or 48×48 recommended (.ico, .png, or .svg).',
              <Input
                id="app-favicon-url"
                type="url"
                value={form.faviconUrl}
                disabled={!canEdit}
                onChange={(e) => setForm((f) => ({ ...f, faviconUrl: e.target.value }))}
                placeholder="https://cdn.example.com/favicon.ico"
              />,
            )}
            {canEdit ? (
              <Button type="button" variant="primary" disabled={saving} onClick={() => void save()}>
                {saving ? 'Saving…' : 'Save application branding'}
              </Button>
            ) : (
              <p className="text-sm text-slate-500">View only — super admin can change branding.</p>
            )}
          </div>
        )}
      </Card>

      <Card
        title="Documents & company block"
        subtitle="Optional document-only logo override and printable header for invoice / BL PDFs"
        accent="from-indigo-500 to-slate-800"
      >
        <div className="space-y-4">
          {field(
            'doc-logo-url',
            'Document logo URL (optional)',
            'If set, used on PDFs instead of the application logo. Same image formats as above.',
            <Input
              id="doc-logo-url"
              type="url"
              value={form.companyLogoUrl}
              disabled={!canEdit}
              onChange={(e) => setForm((f) => ({ ...f, companyLogoUrl: e.target.value }))}
              placeholder="Leave empty to use application logo"
            />,
          )}
          {field(
            'doc-header',
            'Company header block',
            'Legal name, address, GSTIN — used on tax invoices and BL. Optional: add a line BANK: then account / IFSC / UPI for the invoice bank block.',
            <Textarea
              id="doc-header"
              rows={5}
              value={form.documentHeader}
              disabled={!canEdit}
              onChange={(e) => setForm((f) => ({ ...f, documentHeader: e.target.value }))}
              placeholder={"Company legal name\nAddress\nGSTIN: 27AAAAA0000A1Z5\nBANK:\nA/c … IFSC …"}
            />,
          )}
          {canEdit && !loading ? (
            <Button type="button" variant="secondary" disabled={saving} onClick={() => void save()}>
              {saving ? 'Saving…' : 'Save document settings'}
            </Button>
          ) : null}
        </div>
      </Card>
    </>
  )
}
