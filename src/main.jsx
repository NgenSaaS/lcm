import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { Toaster } from 'sonner'
import './icons/fontAwesome'
import './theme/selfHostedFonts'
import './index.css'
import App from './App.jsx'
import { QueryProvider } from './providers/QueryProvider.jsx'
import { I18nProvider } from './i18n/I18nProvider.jsx'
import { bindApiAuth } from './services/apiClient'
import { getImpersonation, impersonationToken, showImpersonationEnded } from './services/impersonation'
import { useAppStore } from './store/useAppStore'
import { STORAGE_KEY } from './services/storageService'
import { bootstrapThemeFromPersistedState, setMarketingSurface } from './theme/applyTheme'
import { isMarketingHost } from './utils/marketingHost'

/** Apply the persisted theme before first paint so there is no flash of default chrome. */
function bootstrapDocumentThemeFromStorage() {
  if (typeof localStorage === 'undefined') return
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    bootstrapThemeFromPersistedState(raw ? JSON.parse(raw)?.state : null)
  } catch {
    bootstrapThemeFromPersistedState(null)
  }
}

// Marketing pages (MarketingLayout) use their own light look; set it before first paint so
// visitors never see the app theme flash on the landing page.
const MARKETING_PATHS = new Set(['/', '/contact', '/privacy', '/terms', '/request-demo', '/thank-you'])
if (
  typeof window !== 'undefined' &&
  isMarketingHost() &&
  (MARKETING_PATHS.has(window.location.pathname) || window.location.pathname.startsWith('/resources/'))
) {
  setMarketingSurface(true)
}

bootstrapDocumentThemeFromStorage()

bindApiAuth({
  // An impersonation tab sends its own short-lived token; other tabs use the cookie session.
  getToken: () => impersonationToken() || useAppStore.getState().auth?.token,
  onUnauthorized: () => {
    if (getImpersonation()) {
      showImpersonationEnded('expired')
      return
    }
    useAppStore.getState().logout()
  },
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <I18nProvider>
        <QueryProvider>
          <App />
          <Toaster richColors position="top-right" closeButton />
        </QueryProvider>
      </I18nProvider>
    </BrowserRouter>
  </StrictMode>,
)
