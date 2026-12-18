import { useEffect, useState } from 'react'
import { useAppStore } from '../store/useAppStore'
import { getApiBaseUrl, getBuildTimeApiBaseUrl } from '../services/apiClient'
import {
  getRuntimeApiBaseUrl,
  setRuntimeApiBaseUrl,
} from '../services/apiEndpointConfig'
import { clearStorageKey } from '../services/storageService'
import { Card } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Alert } from '../components/ui/Alert'
import { Input } from '../components/ui/Input'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { toast } from 'sonner'
import { sendTransactionalEmail, validateBrevoConfig } from '../services/brevoClient'
import { formatBrevoSentToast, isNonMailboxEmail, validateBrevoSendReady } from '../services/brevoSendHelpers'
import { isApiMode } from '../services/apiMode'
import { apiBrevoSend, apiDemoDataStatus, apiGetBrevoSettings, apiRemoveDemoData, apiSeedDemoData } from '../services/crmApi'
import { brevoEditableKey, flushBrevoSettingsToApi } from '../store/useAppStore'
import { withRequestLoading } from '../services/requestLoading'
import { buildFinalEmailHtml, interpolateTemplate } from '../services/emailPlaceholders'
import { pickTemplateForCategory } from '../services/emailTemplatePick'
import { I18N_LANGUAGES } from '../i18n/languages'
import { useI18n } from '../i18n/I18nProvider.jsx'
import { SettingsCodeConventions } from './settings/SettingsCodeConventions.jsx'
import { SettingsAppearance } from './settings/SettingsAppearance.jsx'
import { SettingsAppTour } from './settings/SettingsAppTour.jsx'
import { SettingsQuickEnquiryBot } from './settings/SettingsQuickEnquiryBot.jsx'
import { SettingsCompliance } from './settings/SettingsCompliance.jsx'
import { SettingsBulkImport } from './settings/SettingsBulkImport.jsx'
import { SettingsApplicationBranding } from './settings/SettingsApplicationBranding.jsx'
import { SettingsEnquiryDrafts } from './settings/SettingsEnquiryDrafts.jsx'
import { useEffectiveRole } from '../hooks/useEffectiveRole'
import { SettingsChangesProvider, SettingsSaveBar, useSettingsSection } from '../components/settings/SettingsChanges'
import { useIsSuperUser } from '../hooks/useIsSuperUser'
import { canAccessSettings, canEditSettings, canAccessBulkImport } from '../utils/permissions'

/** Settings, with one pinned bar for every section that holds typed changes (see SettingsChanges). */
export function SettingsPage() {
  return (
    <SettingsChangesProvider>
      <SettingsPageInner />
    </SettingsChangesProvider>
  )
}

function SettingsPageInner() {
  const { t } = useI18n()
  const role = useEffectiveRole()
  const isSuperUser = useIsSuperUser()
  const settingsReadOnly = !canEditSettings(role, isSuperUser)
  const canViewDemoStatus = canAccessSettings(role, isSuperUser)
  const showBulkImportSettings = canAccessBulkImport(role, isSuperUser)
  const locale = useAppStore((s) => s.locale)
  const enabledLocales = useAppStore((s) => s.enabledLocales)
  const setI18nLocale = useAppStore((s) => s.setI18nLocale)
  const toggleI18nLocaleEnabled = useAppStore((s) => s.toggleI18nLocaleEnabled)
  const clearAllData = useAppStore((s) => s.clearAllData)
  const brevoSettings = useAppStore((s) => s.brevoSettings)
  const setBrevoSettings = useAppStore((s) => s.setBrevoSettings)
  const brevoSaved = useAppStore((s) => s.brevoSaved)
  const hydrateBrevoSettings = useAppStore((s) => s.hydrateBrevoSettings)
  const emailTemplates = useAppStore((s) => s.emailTemplates)
  const authUser = useAppStore((s) => s.auth.user)
  const bootstrapFromApi = useAppStore((s) => s.bootstrapFromApi)

  const [confirmClear, setConfirmClear] = useState(false)
  const [testTo, setTestTo] = useState('')
  const [sendingTest, setSendingTest] = useState(false)
  const [demoStatus, setDemoStatus] = useState(null)
  const [demoBusy, setDemoBusy] = useState(false)
  const [confirmRemoveDemo, setConfirmRemoveDemo] = useState(false)
  const [confirmReplaceDemo, setConfirmReplaceDemo] = useState(false)
  const [apiUrlInput, setApiUrlInput] = useState(() => getRuntimeApiBaseUrl())
  const [savingBrevo, setSavingBrevo] = useState(false)
  const [brevoLoading, setBrevoLoading] = useState(isApiMode())

  useEffect(() => {
    if (!isApiMode()) {
      setBrevoLoading(false)
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const b = await apiGetBrevoSettings()
        if (!cancelled) hydrateBrevoSettings(b)
      } catch {
        if (!cancelled) toast.error('Could not load Brevo settings from server')
      } finally {
        if (!cancelled) setBrevoLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [hydrateBrevoSettings])

  useEffect(() => {
    if (!isApiMode() || !canViewDemoStatus) {
      setDemoStatus(null)
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const s = await apiDemoDataStatus()
        if (!cancelled) setDemoStatus(s)
      } catch {
        if (!cancelled) setDemoStatus(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [authUser?.role, authUser?.id, canViewDemoStatus])

  async function sendTestNotification() {
    const to = testTo.trim()
    if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      toast.error('Enter your real inbox in “Send test to” (demo logins like admin@demo.com cannot receive mail).')
      return
    }
    const ready = validateBrevoSendReady(brevoSettings, [to], { apiMode: isApiMode() })
    if (!ready.ok) {
      toast.error(ready.error)
      return
    }
    if (!isApiMode()) {
      const v = validateBrevoConfig({
        apiKey: brevoSettings.apiKey,
        apiKeySet: brevoSettings.apiKeySet,
        senderEmail: brevoSettings.senderEmail,
      })
      if (!v.ok) {
        toast.error(v.error)
        return
      }
    }
    const tpl = pickTemplateForCategory(emailTemplates, 'internal_email', null)
    if (!tpl) {
      toast.error('No internal email template. Restore defaults on Email templates or create one.')
      return
    }
    const ctx = {
      subjectLine: 'Brevo test — Logistics CRM',
      body: '<p>This is a test notification from your CRM Brevo integration.</p>',
      senderName: authUser?.name || brevoSettings.senderName || '',
      senderEmail: authUser?.email || brevoSettings.senderEmail || '',
    }
    const subject = interpolateTemplate(tpl.subjectTemplate, ctx)
    const inner = interpolateTemplate(tpl.bodyHtmlTemplate, ctx)
    const html = buildFinalEmailHtml({
      category: 'internal_email',
      bodyAfterInterpolation: inner,
      branding: tpl.branding,
      appBranding: useAppStore.getState().appBranding,
    })
    setSendingTest(true)
    try {
      if (isApiMode()) {
        await flushBrevoSettingsToApi()
      }
      const payload = {
        sender: {
          email: brevoSettings.senderEmail.trim(),
          name: brevoSettings.senderName || brevoSettings.organizationName || undefined,
        },
        to: [{ email: to }],
        subject,
        htmlContent: html,
        ...(brevoSettings.replyToEmail?.trim()
          ? { replyTo: { email: brevoSettings.replyToEmail.trim() } }
          : {}),
      }
      if (isApiMode()) {
        const res = await apiBrevoSend(payload)
        toast.success(formatBrevoSentToast(res), { duration: 10000 })
      } else {
        const result = await sendTransactionalEmail({
          apiKey: brevoSettings.apiKey,
          sender: {
            email: brevoSettings.senderEmail,
            name: brevoSettings.senderName || brevoSettings.organizationName || undefined,
          },
          to,
          subject,
          htmlContent: html,
          replyTo: brevoSettings.replyToEmail || undefined,
        })
        if (!result.ok) toast.error(result.error || 'Send failed')
        else toast.success(formatBrevoSentToast({ messageId: result.messageId }), { duration: 10000 })
      }
    } catch (e) {
      const d = e?.response?.data?.detail
      toast.error(typeof d === 'string' ? d : e?.message || 'Send failed')
    } finally {
      setSendingTest(false)
    }
  }

  async function saveBrevoSettings() {
    if (!isApiMode()) {
      toast.success('E-mail settings saved on this device')
      return true
    }
    setSavingBrevo(true)
    try {
      await flushBrevoSettingsToApi()
      toast.success('E-mail settings saved')
      return true
    } catch (e) {
      const d = e?.response?.data?.detail
      toast.error(typeof d === 'string' ? d : e?.message || 'Could not save e-mail settings')
      return false
    } finally {
      setSavingBrevo(false)
    }
  }

  // Pinned save bar: e-mail settings are unsaved until the server has accepted them.
  useSettingsSection('email', {
    title: 'E-mail sending',
    order: 1,
    dirty: isApiMode() && !settingsReadOnly && !brevoLoading && brevoEditableKey(brevoSettings) !== brevoEditableKey(brevoSaved),
    save: saveBrevoSettings,
    discard: () => hydrateBrevoSettings(brevoSaved),
  })

  useSettingsSection('server-address', {
    title: 'Server address',
    order: 9,
    dirty: !settingsReadOnly && apiUrlInput.trim() !== (getRuntimeApiBaseUrl() || '').trim(),
    save: () => {
      applyApiUrlOverride()
      return true
    },
    discard: () => setApiUrlInput(getRuntimeApiBaseUrl()),
  })

  function applyApiUrlOverride() {
    const next = apiUrlInput.trim()
    setRuntimeApiBaseUrl(next)
    toast.success(
      next
        ? 'API URL saved — reload the page to apply.'
        : 'API URL override cleared — reload the page to use same-origin /api.',
    )
  }

  function clearApiUrlOverride() {
    setApiUrlInput('')
    setRuntimeApiBaseUrl('')
    toast.success('API URL override cleared — reload the page.')
  }
  function onClear() {
    clearAllData()
    clearStorageKey()
    try {
      useAppStore.persist?.clearStorage?.()
    } catch {
      /* noop */
    }
    toast.success('All local data cleared')
    setConfirmClear(false)
  }

  return (
    <div className="app-page space-y-6">
      <div>
        <h1 className="text-2xl font-black text-slate-900 dark:text-white">{t('settings.title')}</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">{t('settings.subtitle')}</p>
        {settingsReadOnly ? (
          <p className="mt-2 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-100">
            View only — you can review configuration here. Changes require a super admin account.
          </p>
        ) : null}
      </div>


      <Card
        title="E-mail sending"
        subtitle={
          isApiMode()
            ? 'Emails to clients are sent through your Brevo account. Changes save as you type; the bar at the bottom shows anything not saved yet.'
            : 'Emails to clients are sent through your Brevo account.'
        }
        accent="from-sky-500 to-indigo-800"
      >
        {brevoLoading ? (
          <p className="text-sm text-slate-500">Loading e-mail settings…</p>
        ) : (
        <>
        <p className="mb-4 text-xs text-slate-600 dark:text-slate-400">
          Create a key in{' '}
          <a
            className="font-medium text-[var(--color-va-blue)] underline-offset-2 hover:underline"
            href="https://app.brevo.com/settings/keys/api"
            target="_blank"
            rel="noreferrer"
          >
            Brevo → SMTP &amp; API
          </a>
          , then paste it below. Send from an address you have <strong>verified</strong> in Brevo, and send
          test e-mails to a real inbox you can open.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="brevo-api-key" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">Brevo API key</label>
            <Input
                id="brevo-api-key"
              type="password"
              autoComplete="off"
              value={brevoSettings.apiKey || ''}
              disabled={settingsReadOnly}
              onChange={(e) => setBrevoSettings({ apiKey: e.target.value })}
              placeholder={
                brevoSettings.apiKeySet
                  ? `Key saved${brevoSettings.apiKeyHint ? ` (${brevoSettings.apiKeyHint})` : ''} — enter a new key to replace`
                  : 'xkeysib-…'
              }
            />
            {isApiMode() ? (
              <p className="mt-1 text-[11px] text-slate-500">
                The full API key is never returned by the server. Leave blank to keep the existing key.
                Prefer setting <code className="text-[10px]">BREVO_API_KEY</code> on the server in production.
              </p>
            ) : null}
          </div>
          <div>
            <label htmlFor="brevo-sender-email" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">Sender email</label>
            <Input
                id="brevo-sender-email"
              type="email"
              value={brevoSettings.senderEmail}
              disabled={settingsReadOnly}
              onChange={(e) => setBrevoSettings({ senderEmail: e.target.value })}
              placeholder="noreply@yourdomain.com"
            />
          </div>
          <div>
            <label htmlFor="brevo-sender-name" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">Sender name</label>
            <Input
                id="brevo-sender-name"
              value={brevoSettings.senderName}
              disabled={settingsReadOnly}
              onChange={(e) => setBrevoSettings({ senderName: e.target.value })}
              placeholder="Logistics CRM"
            />
          </div>
          <div>
            <label htmlFor="brevo-org-name" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">Organisation display name</label>
            <Input
                id="brevo-org-name"
              value={brevoSettings.organizationName}
              disabled={settingsReadOnly}
              onChange={(e) => setBrevoSettings({ organizationName: e.target.value })}
              placeholder="Used in templates as {{senderCompany}}"
            />
          </div>
          <div>
            <label htmlFor="brevo-reply-to" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">Reply-to (optional)</label>
            <Input
                id="brevo-reply-to"
              type="email"
              value={brevoSettings.replyToEmail}
              disabled={settingsReadOnly}
              onChange={(e) => setBrevoSettings({ replyToEmail: e.target.value })}
              placeholder="sales@yourdomain.com"
            />
          </div>
        </div>
        <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-700">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">
              <label htmlFor="brevo-test-to" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">Send test to</label>
              <Input
                id="brevo-test-to"
                type="email"
                value={testTo}
                disabled={settingsReadOnly}
                onChange={(e) => setTestTo(e.target.value)}
                placeholder="your.real@gmail.com"
              />
            </div>
            <Button type="button" variant="primary" disabled={settingsReadOnly || sendingTest} onClick={sendTestNotification}>
              {sendingTest ? 'Sending…' : 'Send test notification'}
            </Button>
          </div>
          {authUser?.email && isNonMailboxEmail(authUser.email) ? (
            <p className="mt-2 text-xs text-amber-800 dark:text-amber-200">
              Logged in as {authUser.email} — that address cannot receive mail. Type a real inbox above.
            </p>
          ) : null}
        </div>
        <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4 dark:border-slate-700">
          {!settingsReadOnly ? (
          <Button type="button" variant="secondary" disabled={savingBrevo || brevoLoading} onClick={() => void saveBrevoSettings()}>
            {savingBrevo ? 'Saving…' : 'Save Brevo settings'}
          </Button>
          ) : null}
        </div>
        </>
        )}
      </Card>

      <SettingsAppearance readOnly={settingsReadOnly} />
      <SettingsQuickEnquiryBot readOnly={settingsReadOnly} />
      <SettingsAppTour readOnly={settingsReadOnly} />
      <SettingsCompliance readOnly={settingsReadOnly} />
      {showBulkImportSettings ? <SettingsBulkImport readOnly={settingsReadOnly} /> : null}

      <SettingsApplicationBranding />

      <SettingsEnquiryDrafts readOnly={settingsReadOnly} />

      <Card
        title={t('settings.i18n.title')}
        subtitle={t('settings.i18n.subtitle')}
        accent="from-teal-500 to-slate-800"
      >
        <p className="mb-4 text-xs text-slate-600 dark:text-slate-400">{t('settings.i18n.hint')}</p>
        <div className="mb-6">
          <label
            htmlFor="settings-display-locale"
            className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400"
          >
            {t('settings.i18n.display')}
          </label>
          <select
            id="settings-display-locale"
            value={locale}
            disabled={settingsReadOnly}
            onChange={(e) => setI18nLocale(e.target.value)}
            className="w-full max-w-md rounded-none border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
          >
            {I18N_LANGUAGES.filter((l) => enabledLocales.includes(l.code)).map((l) => (
              <option key={l.code} value={l.code}>
                {l.native} ({l.name})
              </option>
            ))}
          </select>
        </div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          {t('settings.i18n.enabled')}
        </p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {I18N_LANGUAGES.map((l) => {
            const checked = enabledLocales.includes(l.code)
            const onlyOne = enabledLocales.length <= 1
            return (
              <li key={l.code} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id={`i18n-lang-${l.code}`}
                  className="h-4 w-4 rounded border-slate-300 text-[var(--color-va-blue)] focus:ring-[var(--color-va-blue)]"
                  checked={checked}
                  disabled={settingsReadOnly || (checked && onlyOne)}
                  onChange={(e) => {
                    const on = e.target.checked
                    if (!on && onlyOne) {
                      toast.error(t('settings.i18n.mustKeepOne'))
                      return
                    }
                    toggleI18nLocaleEnabled(l.code, on)
                  }}
                />
                <label
                  htmlFor={`i18n-lang-${l.code}`}
                  className="cursor-pointer select-none text-sm text-slate-700 dark:text-slate-300"
                >
                  <span className="font-medium">{l.native}</span>{' '}
                  <span className="text-slate-500 dark:text-slate-500">({l.code})</span>
                </label>
              </li>
            )
          })}
        </ul>
      </Card>

      <SettingsCodeConventions readOnly={settingsReadOnly} />

      {/* UX-01: server address and sample-data controls are for IT staff, so they sit in a
          collapsed section at the end instead of leading the page. Nothing was removed. */}
      <details className="lcm-card border border-[var(--lcm-border)] bg-[var(--lcm-surface)] p-4" data-testid="settings-advanced">
        <summary className="cursor-pointer text-sm font-semibold text-[var(--lcm-text)]">
          Advanced settings for your IT team
          <span className="ml-2 font-normal text-[var(--lcm-text-muted)]">Server address and sample data</span>
        </summary>
        <div className="mt-4 space-y-6">
        <Card title="Server address" subtitle="Only change this if your IT team asks you to." accent="from-blue-600 to-slate-800">
          <div className="space-y-4 text-sm text-slate-600 dark:text-slate-300">
            <p>
              <span className="font-semibold text-slate-800 dark:text-white">Build-time </span>
              <code className="rounded-none bg-slate-100 px-2 py-0.5 text-xs dark:bg-slate-800">VITE_API_BASE_URL</code>
              {': '}
              <code className="rounded-none bg-slate-100 px-2 py-0.5 text-xs dark:bg-slate-800">
                {getBuildTimeApiBaseUrl() || '(empty — normal for staging/production images)'}
              </code>
            </p>
            <p>
              <span className="font-semibold text-slate-800 dark:text-white">Effective API (now):</span>{' '}
              <code className="rounded-none bg-slate-100 px-2 py-0.5 text-xs dark:bg-slate-800">
                {getApiBaseUrl() ||
                  (typeof window !== 'undefined' && window.location?.origin
                    ? `${window.location.origin} (same origin → /api/*)`
                    : '(same origin → /api/*)')}
              </code>
            </p>
            {isApiMode() ? (
              <div className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-700">
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400" htmlFor="api-base-url">
                  API base URL override (optional)
                </label>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Leave empty to use same-origin <code className="text-[11px]">/api/*</code> (recommended for
                  local Docker + Vite proxy and for VPS/nginx). Do not set{' '}
                  <code className="text-[11px]">http://127.0.0.1:8000</code> while browsing{' '}
                  <code className="text-[11px]">localhost:5173</code> — cookies will not be sent and login
                  will look broken. Set a full origin only when the API is on another host. Reload after
                  saving.
                </p>
                <Input
                  id="api-base-url"
                  type="url"
                  value={apiUrlInput}
                  disabled={settingsReadOnly}
                  onChange={(e) => setApiUrlInput(e.target.value)}
                  placeholder="https://your-crm-domain.example (or leave empty)"
                />
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="primary" disabled={settingsReadOnly} onClick={applyApiUrlOverride}>
                    Save API URL
                  </Button>
                  {getRuntimeApiBaseUrl() ? (
                    <Button type="button" variant="outline" disabled={settingsReadOnly} onClick={clearApiUrlOverride}>
                      Clear override
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                Local demo mode — data is stored in the browser, not the server API.
              </p>
            )}
          </div>
        </Card>

        {isApiMode() && canViewDemoStatus ? (
          <Card
            title="Sample data"
            subtitle="Example clients and enquiries for training. Your IT team adds or removes them on the server."
            accent="from-violet-600 to-indigo-900"
          >
            <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">
              Status:{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {demoStatus == null
                  ? '…'
                  : demoStatus.installed
                    ? `Installed (${demoStatus.version || 'unknown version'})`
                    : 'Not installed'}
              </strong>
            </p>
            {demoStatus && demoStatus.supported === false ? (
              <Alert variant="info" className="mb-4" title="Sample data cannot be loaded from here">
                <p>
                  {demoStatus.detail ||
                    'Demo seed is provisioned via deploy seed profiles (compose --profile seed / seed-full).'}
                </p>
              </Alert>
            ) : (
              <>
            <p className="mb-4 text-xs text-slate-500 dark:text-slate-500">
              Replace removes existing <code className="text-[11px]">sample_*</code> rows first, then re-inserts fresh demo
              records. Remove deletes only demo rows and clears the marker — your own data is untouched. Brevo settings you
              have configured are preserved when adding or replacing demo data.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="primary"
                disabled={demoBusy || settingsReadOnly}
                onClick={() => {
                  void (async () => {
                    setDemoBusy(true)
                    try {
                      await withRequestLoading(async () => {
                        const s = useAppStore.getState()
                        const out = await apiSeedDemoData(false, {
                          codeConventions: s.codeConventions,
                          codeCounters: s.codeCounters,
                        })
                        if (!out.ok) {
                          toast.info(out.detail || 'Demo data already present')
                          if (out.staffUsersCreated > 0) {
                            await bootstrapFromApi({ force: true })
                            toast.success(`Created ${out.staffUsersCreated} demo app user(s)`)
                          }
                        } else {
                          toast.success('Demo data added')
                          await bootstrapFromApi({ force: true })
                        }
                        setDemoStatus(await apiDemoDataStatus())
                      })
                    } catch (e) {
                      const d = e?.response?.data?.detail
                      toast.error(typeof d === 'string' ? d : e?.message || 'Request failed')
                    } finally {
                      setDemoBusy(false)
                    }
                  })()
                }}
              >
                {demoBusy ? 'Working…' : 'Add demo data'}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={demoBusy || settingsReadOnly}
                onClick={() => setConfirmReplaceDemo(true)}
              >
                Replace demo data
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={demoBusy || settingsReadOnly || !demoStatus?.installed}
                onClick={() => setConfirmRemoveDemo(true)}
              >
                Remove demo data
              </Button>
            </div>
              </>
            )}
            {demoStatus && demoStatus.supported === false && demoStatus?.installed ? (
              <div className="mt-3">
                <Button
                  type="button"
                  variant="danger"
                  disabled={demoBusy || settingsReadOnly}
                  onClick={() => setConfirmRemoveDemo(true)}
                >
                  Clear demo marker
                </Button>
              </div>
            ) : null}
          </Card>
        ) : null}
        </div>
      </details>

      {!isApiMode() ? (
      <Card title="Local data" subtitle="Clears clients, enquiries, quotations, invoices, users, and session" accent="from-emerald-600 to-blue-700">
        <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">
          Resets the mock database and restores default demo users. This cannot be undone.
        </p>
        <Button type="button" variant="danger" disabled={settingsReadOnly} onClick={() => setConfirmClear(true)}>
          Clear all local data
        </Button>
      </Card>
      ) : null}

      <ConfirmDialog
        open={confirmClear}
        title="Clear everything?"
        message="This removes all CRM records and demo users (reset to defaults), then logs you out. Confirm to continue."
        confirmLabel="Clear all"
        onClose={() => setConfirmClear(false)}
        onConfirm={onClear}
      />

      <ConfirmDialog
        open={confirmReplaceDemo}
        title="Replace demo data?"
        message="This deletes existing sample_* rows and inserts a fresh demo set. Other CRM records are not removed."
        confirmLabel="Replace"
        onClose={() => setConfirmReplaceDemo(false)}
        onConfirm={() => {
          setConfirmReplaceDemo(false)
          void (async () => {
            setDemoBusy(true)
            try {
              await withRequestLoading(async () => {
                const s = useAppStore.getState()
                await apiSeedDemoData(true, {
                  codeConventions: s.codeConventions,
                  codeCounters: s.codeCounters,
                })
                toast.success('Demo data replaced')
                await bootstrapFromApi({ force: true })
                setDemoStatus(await apiDemoDataStatus())
              })
            } catch (e) {
              const d = e?.response?.data?.detail
              toast.error(typeof d === 'string' ? d : e?.message || 'Request failed')
            } finally {
              setDemoBusy(false)
            }
          })()
        }}
      />

      <ConfirmDialog
        open={confirmRemoveDemo}
        title="Remove demo data?"
        message="Deletes all sample_* clients, enquiries, quotations, invoices, and demo email templates from the server. Your own records stay."
        confirmLabel="Remove"
        onClose={() => setConfirmRemoveDemo(false)}
        onConfirm={() => {
          setConfirmRemoveDemo(false)
          void (async () => {
            setDemoBusy(true)
            try {
              await withRequestLoading(async () => {
                await apiRemoveDemoData()
                toast.success('Demo data removed')
                await bootstrapFromApi({ force: true })
                setDemoStatus(await apiDemoDataStatus())
              })
            } catch (e) {
              const d = e?.response?.data?.detail
              toast.error(typeof d === 'string' ? d : e?.message || 'Request failed')
            } finally {
              setDemoBusy(false)
            }
          })()
        }}
      />
      <SettingsSaveBar hidden={settingsReadOnly} />
    </div>
  )
}
