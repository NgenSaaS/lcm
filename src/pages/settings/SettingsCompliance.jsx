import { useEffect, useState } from 'react'
import { Card } from '../../components/ui/Card'
import { isApiMode } from '../../services/apiMode'
import { apiGetUiSettings, apiPutUiSettings } from '../../services/crmApi'
import { toast } from 'sonner'
import { useAppStore } from '../../store/useAppStore'
import { selectEnabledModules } from '../../utils/authSession'
import { isModuleEnabled } from '../../utils/tenantModules'

export function SettingsCompliance({ readOnly = false }) {
  const enabledModules = useAppStore(selectEnabledModules)
  const toolkitOn = isModuleEnabled(enabledModules, 'compliance_toolkit')
  const [strict, setStrict] = useState(false)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!isApiMode() || !toolkitOn) return
    let cancelled = false
    void (async () => {
      try {
        const data = await apiGetUiSettings()
        if (!cancelled) setStrict(Boolean(data?.strictComplianceValidation))
      } catch {
        /* ignore */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [toolkitOn])

  if (!toolkitOn) return null

  return (
    <Card
      title="Compliance toolkit"
      subtitle="GSTIN/IEC validators, HS helper, document readiness — not ICEGATE filing"
      accent="from-amber-600 to-slate-800"
    >
      <label className="flex cursor-pointer items-start gap-3 border border-slate-200 bg-slate-50/80 p-3 text-sm dark:border-slate-600 dark:bg-slate-800/50">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 accent-[var(--color-va-blue)]"
          checked={strict}
          disabled={readOnly || loading || !isApiMode()}
          onChange={(e) => {
            const next = e.target.checked
            setStrict(next)
            void (async () => {
              setLoading(true)
              try {
                await apiPutUiSettings({ strictComplianceValidation: next })
                toast.success(next ? 'Strict GSTIN/IEC validation enabled' : 'Strict validation disabled')
              } catch (err) {
                setStrict(!next)
                toast.error(err?.response?.data?.detail || err?.message || 'Could not save')
              } finally {
                setLoading(false)
              }
            })()
          }}
        />
        <span>
          <span className="font-semibold text-slate-800 dark:text-slate-100">Strict GSTIN / IEC validation</span>
          <span className="mt-1 block text-xs text-slate-500">
            When on, invalid GSTIN or IEC blocks save on client and enquiry forms. When off, checks show as soft
            warnings only.
          </span>
        </span>
      </label>
    </Card>
  )
}
