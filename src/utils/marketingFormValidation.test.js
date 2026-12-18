import { describe, expect, it } from 'vitest'
import {
  hasFieldErrors,
  validateContactForm,
  validateDemoForm,
} from './marketingFormValidation'

describe('validateContactForm', () => {
  it('returns empty object when all required fields valid', () => {
    expect(
      validateContactForm({
        companyName: 'Acme Freight',
        contactName: 'Jane Doe',
        contactEmail: 'jane@acme.com',
        message: 'Hello',
      }),
    ).toEqual({})
  })

  it('returns per-field errors for empty form', () => {
    const errors = validateContactForm({})
    expect(errors.companyName).toBeTruthy()
    expect(errors.contactName).toBeTruthy()
    expect(errors.contactEmail).toBe('Please enter your business email.')
    expect(errors.message).toBeTruthy()
    expect(hasFieldErrors(errors)).toBe(true)
  })

  it('rejects invalid email', () => {
    const errors = validateContactForm({
      companyName: 'Acme',
      contactName: 'Jane',
      contactEmail: 'not-an-email',
      message: 'Hi',
    })
    expect(errors.contactEmail).toBe('Please enter your business email.')
  })
})

describe('validateDemoForm', () => {
  it('returns empty object when valid', () => {
    expect(
      validateDemoForm({
        companyName: 'Acme Freight',
        contactName: 'Jane Doe',
        contactEmail: 'jane@acme.com',
        ndaAccepted: true,
      }),
    ).toEqual({})
  })

  it('requires NDA acknowledgement', () => {
    const errors = validateDemoForm({
      companyName: 'Acme',
      contactName: 'Jane',
      contactEmail: 'jane@acme.com',
      ndaAccepted: false,
    })
    expect(errors.ndaAccepted).toBeTruthy()
  })
})
