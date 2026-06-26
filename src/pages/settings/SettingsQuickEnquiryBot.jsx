import { Card } from '../../components/ui/Card'
import { useAppStore } from '../../store/useAppStore'
import { toast } from 'sonner'
import { QuickEnquiryIcon } from '../../components/quickEnquiry/QuickEnquiryIcon'

export function SettingsQuickEnquiryBot({ readOnly = false }) {
  const enabled = useAppStore((s) => s.quickEnquiryBotEnabled !== false)
  const setQuickEnquiryBotEnabled = useAppStore((s) => s.setQuickEnquiryBotEnabled)

  return (
    <Card
      title="Quick enquiry bot"
      subtitle="Floating assistant for sales to capture enquiries in under a minute"
      accent="from-violet-600 to-indigo-800"
    >
      <div className="mb-4 flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center border border-blue-700/30 bg-[var(--color-va-blue)] text-white shadow-md">
          <QuickEnquiryIcon className="h-6 w-6" variant="on-blue" showCrate={false} />
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          When enabled, sales, admin, and management users see a floating button at the bottom-right of the app. It
          walks through client, route, cargo, and timing — then creates a full enquiry record (source: Quick enquiry
          bot) and opens the standard edit form for anything else.
        </p>
      </div>
      <label className="flex cursor-pointer items-start gap-3 border border-slate-200 bg-slate-50/80 p-3 text-sm dark:border-slate-600 dark:bg-slate-800/50">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 accent-[var(--color-va-blue)]"
          checked={Boolean(enabled)}
          disabled={readOnly}
          onChange={(e) => {
            void (async () => {
              try {
                await setQuickEnquiryBotEnabled(e.target.checked)
                toast.success(e.target.checked ? 'Quick enquiry bot enabled' : 'Quick enquiry bot disabled')
              } catch (err) {
                toast.error(err?.response?.data?.detail || err?.message || 'Could not save')
              }
            })()
          }}
        />
        <span>
          <span className="font-semibold text-slate-900 dark:text-white">Show quick enquiry button</span>
          <span className="mt-0.5 block text-xs text-slate-600 dark:text-slate-400">
            Visible to admin, sales, and boss roles. Pricing users do not see the button.
          </span>
        </span>
      </label>
    </Card>
  )
}
