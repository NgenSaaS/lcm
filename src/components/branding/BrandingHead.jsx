import { useEffect } from 'react'
import { useMarketingBrand } from '../../hooks/useMarketingBrand'
import { isMarketingHost } from '../../utils/marketingHost'
import { BRAND_FAVICON } from '../../config/brandAssets'

function faviconMime(url) {
  const u = String(url || '').toLowerCase()
  if (u.endsWith('.svg')) return 'image/svg+xml'
  if (u.endsWith('.ico')) return 'image/x-icon'
  return 'image/png'
}

function isMarketingDocumentPath() {
  if (typeof window === 'undefined') return false
  const p = window.location.pathname
  return (
    p === '/' ||
    p.startsWith('/contact') ||
    p.startsWith('/request-demo') ||
    p.startsWith('/privacy') ||
    p.startsWith('/terms') ||
    p.startsWith('/resources')
  )
}

export function BrandingHead() {
  const { name, faviconUrl } = useMarketingBrand()

  useEffect(() => {
    if (typeof document === 'undefined') return
    // Apex marketing pages set title via MarketingDocumentMeta
    if (isMarketingHost() && isMarketingDocumentPath()) return
    document.title = name
  }, [name])

  useEffect(() => {
    if (typeof document === 'undefined') return
    // Kit favicon only on apex; tenants without a custom favicon keep the document default.
    const href = faviconUrl || (isMarketingHost() ? BRAND_FAVICON : '')
    if (!href) return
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
