import { describe, expect, it } from 'vitest'
import {
  apiErrorMessage,
  buildPolicyBody,
  confidenceTone,
  dateInputType,
  fieldLabel,
  formatConfidence,
  fromFormValues,
  isAutomationManager,
  isConflict,
  isValidIsoDate,
  missingMandatory,
  routeLine,
  toFormValues,
} from './automationShared'

describe('automation form mapping', () => {
  it('round-trips extracted values without inventing data', () => {
    const extracted = {
      origin: 'Chennai',
      destination: 'Hamburg',
      containerQuantity: 2,
      grossWeightKg: 18000,
      requiredServices: ['customs', 'trucking'],
      incoterms: null,
    }
    const form = toFormValues(extracted)
    expect(form.origin).toBe('Chennai')
    expect(form.containerQuantity).toBe('2')
    expect(form.requiredServices).toBe('customs, trucking')
    expect(form.incoterms).toBe('')
    const { extracted: back, errors } = fromFormValues(form)
    expect(errors).toEqual({})
    expect(back.origin).toBe('Chennai')
    expect(back.containerQuantity).toBe(2)
    expect(back.grossWeightKg).toBe(18000)
    expect(back.requiredServices).toEqual(['customs', 'trucking'])
    expect(back.incoterms).toBeNull()
    expect(back.pol).toBeNull()
  })

  it('reports invalid numbers and dates instead of sending them', () => {
    const { extracted, errors } = fromFormValues({
      containerQuantity: '2.5',
      grossWeightKg: 'heavy',
      cargoReadyDate: '2026-02-30',
      volumeCbm: '1,200.5',
      incoterms: 'fob',
    })
    expect(errors.containerQuantity).toMatch(/whole/)
    expect(errors.grossWeightKg).toBeTruthy()
    expect(errors.cargoReadyDate).toMatch(/valid date/)
    expect(extracted.cargoReadyDate).toBeNull()
    expect(extracted.containerQuantity).toBeNull()
    expect(extracted.volumeCbm).toBe(1200.5)
    expect(extracted.incoterms).toBe('FOB')
  })

  it('keeps dates as the client wrote them (never guesses a year)', () => {
    const { extracted, errors } = fromFormValues({ cargoReadyDate: '28 Nov', shipmentDate: '2026-12-05' })
    expect(errors).toEqual({})
    expect(extracted.cargoReadyDate).toBe('28 Nov')
    expect(extracted.shipmentDate).toBe('2026-12-05')
    expect(isValidIsoDate('2028-02-29')).toBe(true)
    expect(isValidIsoDate('2026-02-29')).toBe(false)
    expect(dateInputType('')).toBe('date')
    expect(dateInputType('2026-12-05')).toBe('date')
    expect(dateInputType('05 Dec 2026')).toBe('text')
  })

  it('mirrors the backend mandatory-field rule', () => {
    expect(missingMandatory({})).toEqual(['origin', 'destination', 'transportMode', 'commodity', 'cargoQuantity'])
    expect(
      missingMandatory({ pol: 'INMAA', pod: 'DEHAM', transportMode: 'sea', commodity: 'yarn', packages: 4 }),
    ).toEqual([])
    expect(fieldLabel('cargoQuantity')).toMatch(/Cargo quantity/)
    expect(fieldLabel('grossWeightKg')).toBe('Gross weight (kg)')
  })
})

describe('automation display helpers', () => {
  it('formats confidence and tones', () => {
    expect(formatConfidence(0.934)).toBe('93%')
    expect(formatConfidence(null)).toBe('—')
    expect(confidenceTone(0.9)).toBe('green')
    expect(confidenceTone(0.75)).toBe('yellow')
    expect(confidenceTone(0.4)).toBe('red')
  })

  it('builds route lines', () => {
    expect(routeLine({ origin: 'Chennai', destination: 'Hamburg' })).toBe('Chennai → Hamburg')
    expect(routeLine({ pol: 'INMAA' })).toBe('INMAA → ?')
    expect(routeLine({})).toBe('')
  })

  it('reads API errors and conflicts', () => {
    const conflict = { response: { status: 409, data: { detail: 'Changed by someone else' } } }
    expect(isConflict(conflict)).toBe(true)
    expect(apiErrorMessage(conflict)).toBe('Changed by someone else')
    expect(apiErrorMessage(new Error('boom'))).toBe('boom')
    expect(apiErrorMessage({}, 'fallback')).toBe('fallback')
  })

  it('identifies managers like the backend', () => {
    expect(isAutomationManager('admin')).toBe(true)
    expect(isAutomationManager('boss')).toBe(true)
    expect(isAutomationManager('sales')).toBe(false)
    expect(isAutomationManager('sales', true)).toBe(true)
  })
})

describe('buildPolicyBody', () => {
  const base = {
    scope: 'global',
    branchId: '',
    userId: '',
    enabled: true,
    pendingThreshold: '10',
    minConfidencePct: '85',
    requireMandatoryFields: true,
    eligibleCategories: ['QUOTATION_REQUEST'],
    gracePeriodMinutes: '15',
    maxBatchSize: '25',
    maxApprovalsPerRun: '50',
    maxRetries: '3',
  }

  it('builds the API body with confidence as a fraction', () => {
    const { body, error } = buildPolicyBody(base)
    expect(error).toBeUndefined()
    expect(body).toMatchObject({ scope: 'global', branchId: null, userId: null, pendingThreshold: 10, minConfidence: 0.85 })
  })

  it('rejects invalid input', () => {
    expect(buildPolicyBody({ ...base, pendingThreshold: '-1' }).error).toMatch(/threshold/)
    expect(buildPolicyBody({ ...base, pendingThreshold: '' }).error).toMatch(/threshold/)
    expect(buildPolicyBody({ ...base, minConfidencePct: '120' }).error).toMatch(/confidence/)
    expect(buildPolicyBody({ ...base, scope: 'branch' }).error).toMatch(/branch/)
    expect(buildPolicyBody({ ...base, scope: 'user' }).error).toMatch(/member/)
    expect(buildPolicyBody({ ...base, eligibleCategories: [] }).error).toMatch(/category/)
  })

  it('only sends the id that matches the scope', () => {
    const { body } = buildPolicyBody({ ...base, scope: 'user', userId: 'u1', branchId: 'b1' })
    expect(body.userId).toBe('u1')
    expect(body.branchId).toBeNull()
  })
})
