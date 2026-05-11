import { useEffect, useState } from 'react'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Textarea } from '../../components/ui/Textarea'
import { Button } from '../../components/ui/Button'
import { toast } from 'sonner'
import { isApiMode } from '../../services/apiMode'
import { apiGetCrmBranding, apiPutCrmBranding } from '../../services/crmApi'

/**
 * Company logo + printable header for freight invoice / BL PDF templates (Settings → Documents).
 */
export function SettingsDocumentsBranding() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [logoUrl, setLogoUrl] = useState('')
  const [header, setHeader] = useState('')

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
        setLogoUrl(b.companyLogoUrl || '')
        setHeader(b.documentHeader || '')
      } catch {
        if (!cancelled) toast.error('Could not load document branding')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  async function save() {
    if (!isApiMode()) {
      toast.message('Document branding is stored on the server — enable API mode to save.')
      return
    }
    setSaving(true)
    try {
      await apiPutCrmBranding({ companyLogoUrl: logoUrl.trim(), documentHeader: header })
      toast.success('Document branding saved')
    } catch (e) {
      const d = e?.response?.data?.detail
      toast.error(typeof d === 'string' ? d : e?.message || 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  if (!isApiMode()) {
    return (
      <Card
        title="Documents & company branding"
        subtitle="Logo and header text overlaid on freight invoice and bill of lading PDFs"
        accent="from-violet-500 to-slate-800"
      >
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Connect to the CRM API to configure document branding. In local demo mode without the API,
          uploads are unavailable.
        </p>
      </Card>
    )
  }

  return (
    <Card
      title="Documents & company branding"
      subtitle="Used on downloadable invoice / BL outputs (PDF or Word)"
      accent="from-violet-500 to-slate-800"
    >
      {loading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400" htmlFor="doc-logo-url">
              Company logo URL
            </label>
            <Input
              id="doc-logo-url"
              type="url"
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder="https://your-cdn/logo.png — PNG/JPEG/WebP"
            />
            <p className="mt-1 text-xs text-slate-500">
              Raster image recommended. Shown top-left on invoice and BL templates.
            </p>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400" htmlFor="doc-header">
              Company header block
            </label>
            <Textarea
              id="doc-header"
              rows={5}
              value={header}
              onChange={(e) => setHeader(e.target.value)}
              placeholder="Legal name, address, GST / tax IDs, bank tagline… (multiple lines)"
            />
          </div>
          <Button type="button" variant="primary" disabled={saving} onClick={() => void save()}>
            {saving ? 'Saving…' : 'Save branding'}
          </Button>
        </div>
      )}
    </Card>
  )
}
