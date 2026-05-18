import { useEffect } from 'react'
import { useAppBranding } from '../../hooks/useAppBranding'

function faviconMime(url) {
  const u = String(url || '').toLowerCase()
  if (u.endsWith('.svg')) return 'image/svg+xml'
  if (u.endsWith('.ico')) return 'image/x-icon'
  return 'image/png'
}

export function BrandingHead() {
  const { name, faviconUrl } = useAppBranding()

  useEffect(() => {
    if (typeof document === 'undefined') return
    document.title = name
  }, [name])

  useEffect(() => {
    if (typeof document === 'undefined') return
    const href = faviconUrl || '/favicon.svg'
    let link = document.querySelector('link[rel="icon"]')
    if (!link) {
      link = document.createElement('link')
      link.setAttribute('rel', 'icon')
      document.head.appendChild(link)
    }
    link.setAttribute('href', href)
    link.setAttribute('type', faviconMime(href))
  }, [faviconUrl])

  return null
}
