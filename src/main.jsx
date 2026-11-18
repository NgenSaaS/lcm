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
import { useAppStore } from './store/useAppStore'
import { STORAGE_KEY } from './services/storageService'
import { bootstrapThemeFromPersistedState } from './theme/applyTheme'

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

bootstrapDocumentThemeFromStorage()

bindApiAuth({
  getToken: () => useAppStore.getState().auth?.token,
  onUnauthorized: () => useAppStore.getState().logout(),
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
