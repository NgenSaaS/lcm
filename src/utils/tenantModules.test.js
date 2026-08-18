import { describe, expect, it } from 'vitest'
import {
  cascadeHint,
  isModuleEnabled,
  moduleForPath,
  resolveModuleCascade,
} from './tenantModules'

const catalog = [
  { code: 'dashboard', label: 'Dashboard', alwaysOn: true, dependsOn: [] },
  { code: 'clients', label: 'Clients', alwaysOn: false, dependsOn: [] },
  { code: 'enquiries', label: 'Enquiries', alwaysOn: false, dependsOn: ['clients'] },
  { code: 'doc_ingest', label: 'Document ingest', alwaysOn: false, dependsOn: ['enquiries'] },
  { code: 'quotations', label: 'Quotations', alwaysOn: false, dependsOn: ['enquiries'] },
  { code: 'invoices', label: 'Invoices', alwaysOn: false, dependsOn: ['quotations'] },
  { code: 'shipments', label: 'Shipments', alwaysOn: false, dependsOn: ['invoices'] },
  { code: 'client_portal', label: 'Client Portal', alwaysOn: false, dependsOn: ['clients'] },
  { code: 'reports', label: 'Reports', alwaysOn: false, dependsOn: [] },
]

describe('tenantModules cascade', () => {
  it('disabling clients turns off dependents', () => {
    const after = resolveModuleCascade({ clients: false }, catalog, { clients: false })
    expect(after.clients).toBe(false)
    expect(after.enquiries).toBe(false)
    expect(after.doc_ingest).toBe(false)
    expect(after.quotations).toBe(false)
    expect(after.invoices).toBe(false)
    expect(after.shipments).toBe(false)
    expect(after.client_portal).toBe(false)
    expect(after.reports).toBe(true)
  })

  it('enabling shipments turns on prerequisites', () => {
    const base = {
      clients: false,
      enquiries: false,
      quotations: false,
      invoices: false,
      shipments: false,
      client_portal: false,
      reports: true,
    }
    const after = resolveModuleCascade({ ...base, shipments: true }, catalog, { shipments: true })
    expect(after.shipments).toBe(true)
    expect(after.clients).toBe(true)
  })

  it('maps paths to modules and treats empty list as all-on', () => {
    expect(moduleForPath('/quotations/new')).toBe('quotations')
    expect(moduleForPath('/ingest')).toBe('doc_ingest')
    expect(moduleForPath('/ingest/dxj_1')).toBe('doc_ingest')
    expect(isModuleEnabled([], 'clients')).toBe(true)
    expect(isModuleEnabled(['clients'], 'enquiries')).toBe(false)
  })

  it('disabling enquiries cascades document ingest off', () => {
    const after = resolveModuleCascade({ enquiries: false }, catalog, { enquiries: false })
    expect(after.enquiries).toBe(false)
    expect(after.doc_ingest).toBe(false)
  })

  it('builds cascade hint text', () => {
    expect(cascadeHint('clients', false, catalog)).toContain('Enquiries')
  })
})
