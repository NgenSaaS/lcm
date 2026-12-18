import { describe, it, expect } from 'vitest'
import {
  displayAppName,
  mergeEmailBranding,
  resolveDocumentLogoUrl,
  normalizeAppBranding,
  splitAppNameForSidebar,
  getSidebarInitials,
} from './appBranding'

describe('appBranding', () => {
  it('displayAppName falls back to default', () => {
    expect(displayAppName({})).toBe('Logistics CRM')
    expect(displayAppName({ applicationName: 'Acme Freight' })).toBe('Acme Freight')
  })

  it('resolveDocumentLogoUrl prefers company logo', () => {
    expect(
      resolveDocumentLogoUrl({
        companyLogoUrl: 'https://a/doc.png',
        applicationLogoUrl: 'https://a/app.png',
      }),
    ).toBe('https://a/doc.png')
    expect(resolveDocumentLogoUrl({ applicationLogoUrl: 'https://a/app.png' })).toBe('https://a/app.png')
  })

  it('splitAppNameForSidebar splits space and camelCase', () => {
    expect(splitAppNameForSidebar('Logistics CRM')).toEqual({ line1: 'Logistics', line2: 'CRM' })
    expect(splitAppNameForSidebar('FreightDesk')).toEqual({ line1: 'Freight', line2: 'Desk' })
    expect(splitAppNameForSidebar('NgenSaaS')).toEqual({ line1: 'Ngen', line2: 'SaaS' })
  })

  it('getSidebarInitials uses first letter of each line', () => {
    expect(getSidebarInitials('FreightDesk')).toEqual({ initial1: 'F', initial2: 'D' })
    expect(getSidebarInitials('Logistics CRM')).toEqual({ initial1: 'L', initial2: 'C' })
  })

  it('mergeEmailBranding fills from app settings', () => {
    const merged = mergeEmailBranding(
      { logoUrl: '', companyName: '' },
      normalizeAppBranding({
        applicationName: 'ShipCo',
        applicationLogoUrl: 'https://cdn/logo.png',
      }),
    )
    expect(merged.companyName).toBe('ShipCo')
    expect(merged.logoUrl).toBe('https://cdn/logo.png')
  })
})
