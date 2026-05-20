import { createPortal } from 'react-dom'
import { useRequestLoading } from '../../hooks/useRequestLoading'
import { AppLoaderBrand } from './AppLoaderBrand'

/**
 * Global loader: top progress bar (while any request is active) + centered logo/name
 * after a short delay (avoids flash on fast calls). No solid white card — brand floats on blur.
 */
export function AppRequestLoader() {
  const { active, visible } = useRequestLoading()

  if (!active && !visible) return null

  return createPortal(
    <>
      {active ? (
        <div className="app-request-loader__bar is-visible" aria-hidden />
      ) : null}
      {visible ? (
        <div
          className="app-request-loader__overlay"
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label="Loading"
        >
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
      ) : null}
    </>,
    document.body,
  )
}
