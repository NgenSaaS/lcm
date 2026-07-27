/**
 * Shared empty / error / loading body for CRM module list pages.
 * Page chrome (title + actions) stays mounted so the shell never looks blank.
 */
import { Button } from '../ui/Button'
import { ListPageLoading } from './ListPageLoading'

export function ListPageBody({
  loading,
  error,
  onRetry,
  loadingTitle,
  loadingSubtitle = 'Loading…',
  children,
}) {
  if (loading) {
    return (
      <ListPageLoading title={loadingTitle} subtitle={loadingSubtitle} showTitle={false} />
    )
  }
  if (error) {
    const message =
      typeof error?.response?.data?.detail === 'string'
        ? error.response.data.detail
        : error?.message || 'Could not load this list from the server.'
    return (
      <div
        className="border border-[var(--lcm-danger)] bg-[var(--lcm-danger-soft)] px-4 py-6 text-sm text-[var(--lcm-danger-ink,#991b1b)]"
        role="alert"
      >
        <p className="font-semibold">Could not load data</p>
        <p className="mt-1 opacity-90">{message}</p>
        {onRetry ? (
          <Button type="button" variant="outline" className="mt-4" onClick={() => void onRetry()}>
            Retry
          </Button>
        ) : null}
      </div>
    )
  }
  return children
}
