/**
 * Shared empty / error / loading body for CRM module list pages.
 * Page chrome (title + actions) stays mounted so the shell never looks blank.
 */
import { Button } from '../ui/Button'
import { Alert } from '../ui/Alert'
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
      <Alert variant="danger" title="Could not load data">
        <p>{message}</p>
        {onRetry ? (
          <Button type="button" variant="outline" className="mt-4" onClick={() => void onRetry()}>
            Retry
          </Button>
        ) : null}
      </Alert>
    )
  }
  return children
}
