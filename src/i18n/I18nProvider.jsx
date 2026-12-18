import { createContext, useCallback, useContext, useEffect, useMemo } from 'react'
import { useAppStore } from '../store/useAppStore'
import { isRtlLocale } from './languages'
import { translate } from './translate'

const I18nContext = createContext({
  locale: 'en',
  t: (key) => key,
  isRtl: false,
})

export function I18nProvider({ children }) {
  const locale = useAppStore((s) => s.locale)
  const t = useCallback((key) => translate(locale, key), [locale])
  const isRtl = isRtlLocale(locale)

  useEffect(() => {
    const root = document.documentElement
    root.lang = locale || 'en'
    root.dir = isRtl ? 'rtl' : 'ltr'
  }, [locale, isRtl])

  const value = useMemo(() => ({ locale, t, isRtl }), [locale, t, isRtl])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n() {
  return useContext(I18nContext)
}
