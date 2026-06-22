import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { useAppStore } from '../../store/useAppStore'
import { clearTourCompletedForRole, dispatchStartAppTour } from '../../services/appTour/tourStorage'
import { useEffectiveRole } from '../../hooks/useEffectiveRole'
import { toast } from 'sonner'

export function SettingsAppTour({ readOnly = false }) {
  const appTourEnabled = useAppStore((s) => s.appTourEnabled)
  const setAppTourEnabled = useAppStore((s) => s.setAppTourEnabled)
  const role = useEffectiveRole()

  return (
    <Card
      title="App tour"
      subtitle="Guided walkthrough tailored to each user role"
      accent="from-cyan-600 to-blue-800"
    >
      <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">
        When enabled, users see a short guided tour the first time they sign in with a given role. Steps highlight
        navigation items they can access. Users can skip the tour or restart it from Help.
      </p>
      <label className="mb-4 flex cursor-pointer items-start gap-3 border border-slate-200 bg-slate-50/80 p-3 text-sm dark:border-slate-600 dark:bg-slate-800/50">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 accent-[var(--color-va-blue)]"
          checked={Boolean(appTourEnabled)}
          disabled={readOnly}
          onChange={(e) => {
            void (async () => {
              try {
                await setAppTourEnabled(e.target.checked)
                toast.success(e.target.checked ? 'App tour enabled' : 'App tour disabled')
              } catch (err) {
                toast.error(err?.response?.data?.detail || err?.message || 'Could not save')
              }
            })()
          }}
        />
        <span>
          <span className="font-semibold text-slate-900 dark:text-white">Enable app tour</span>
          <span className="mt-0.5 block text-xs text-slate-600 dark:text-slate-400">
            Turn off to stop auto-starting the tour for all users. Manual start from Help still works when enabled.
          </span>
        </span>
      </label>
      <Button
        type="button"
        variant="outline"
        disabled={readOnly || !appTourEnabled}
        onClick={() => {
          if (role) clearTourCompletedForRole(role)
          dispatchStartAppTour()
          toast.success('Tour started')
        }}
      >
        Preview tour (your role)
      </Button>
    </Card>
  )
}
