import { describe, expect, it } from 'vitest'
import { changedModules, formErrors, formFromServer, previewFor, timeZoneOptions, withBrowserFormats } from './documentNumberingShared'

const server = {
  enquiry: { prefix: 'ENQ', suffix: '', digits: 6, appendDate: true, datePattern: 'MM/YYYY', separator: '-', timeZone: 'Asia/Kolkata', nextNumber: 45, configured: true },
  quotation: { prefix: 'Q', suffix: '', digits: 6, appendDate: true, datePattern: 'MM/YYYY', separator: '-', timeZone: 'Asia/Kolkata', nextNumber: 1, configured: false },
  invoice: { prefix: 'INV', suffix: '', digits: 6, appendDate: true, datePattern: 'MM/YYYY', separator: '-', timeZone: 'Asia/Kolkata', nextNumber: 1, configured: false },
}

describe('document numbering settings', () => {
  it('sends only what changed, with numbers as numbers', () => {
    const form = formFromServer(server)
    expect(changedModules(form, server)).toBeNull()
    form.invoice = { ...form.invoice, prefix: 'TAX', digits: '4', nextNumber: '501' }
    expect(changedModules(form, server)).toEqual({ modules: { invoice: { prefix: 'TAX', digits: 4, nextNumber: 501 } } })
  })

  it('offers a customised browser format only for types the workspace never saved', () => {
    const browser = {
      enquiry: { prefix: 'E', digits: 4 },
      quotation: { prefix: 'QT', digits: 5, appendDate: false },
      invoice: { prefix: 'INV', suffix: '', digits: 6, appendDate: true, datePattern: 'MM/YYYY', separator: '-' },
    }
    const { form, fromBrowser } = withBrowserFormats(formFromServer(server), server, browser)
    expect(fromBrowser).toEqual(['quotation'])
    expect(form.enquiry.prefix).toBe('ENQ')
    expect(form.quotation).toMatchObject({ prefix: 'QT', digits: '5', appendDate: false })
    expect(changedModules(form, server).modules.quotation).toMatchObject({ prefix: 'QT', digits: 5, appendDate: false })
  })

  it('flags invalid values and previews the next number', () => {
    const form = formFromServer(server)
    form.enquiry.digits = '13'
    form.invoice.nextNumber = '0'
    expect(Object.keys(formErrors(form)).sort()).toEqual(['enquiry.digits', 'invoice.nextNumber'])
    expect(previewFor('quotation', { ...formFromServer(server).quotation, appendDate: false, digits: '3' })).toBe('Q-001')
    expect(timeZoneOptions('Asia/Kolkata')[0]).toBe('Asia/Kolkata')
  })
})
