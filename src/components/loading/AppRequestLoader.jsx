import { createPortal } from 'react-dom'
import { useRequestLoading } from '../../hooks/useRequestLoading'
import { AppLoaderBrand } from './AppLoaderBrand'

/**
 * Global overlay for in-flight API requests (axios via apiClient + requestFetch).
 * Renders at document body with branded logo/name and a slim top progress bar.
 */
export function AppRequestLoader() {
  const { visible, active } = useRequestLoading()

  if (!active && !visible) return null

  return createPortal(
    <>
      <div
        className={`app-request-loader__bar ${visible ? 'is-visible' : ''}`}
        aria-hidden
      />
      {visible ? (
        <div
          className="app-request-loader__overlay"
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label="Loading"
        >
          <div className="app-request-loader__panel">
            <AppLoaderBrand />
            <p className="app-request-loader__status">
              <span className="app-request-loader__status-text">Loading</span>
              <span className="app-request-loader__dots" aria-hidden>
                <span>.</span>
                <span>.</span>
                <span>.</span>
              </span>
            </p>
          </div>
        </div>
      ) : null}
    </>,
    document.body,
  )
}
