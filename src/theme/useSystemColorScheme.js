/**
 * Live `prefers-color-scheme` value. Shared by `ThemeProvider` (to resolve the
 * `system` colour mode) and the Theme Manager (so previews match what the user
 * is actually looking at when the OS theme flips).
 */
import { useEffect, useState } from 'react'
import { subscribeSystemColorScheme, systemPrefersDark } from './applyTheme'

export function useSystemPrefersDark() {
  const [prefersDark, setPrefersDark] = useState(systemPrefersDark)
  useEffect(() => subscribeSystemColorScheme(setPrefersDark), [])
  return prefersDark
}
