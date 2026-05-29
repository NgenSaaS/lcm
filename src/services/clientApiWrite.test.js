import { describe, expect, it } from 'vitest'
import { clientToApiWrite } from './clientApiWrite'

describe('clientToApiWrite', () => {
  it('strips read-only timestamps', () => {
    expect(
      clientToApiWrite({
        clientName: 'Acme',
        email: 'a@b.com',
        phone: '1',
        createdAt: '2026-05-29T05:29:52.425Z',
        portalInitialPassword: 'abc',
      }),
    ).toEqual({
      clientName: 'Acme',
      email: 'a@b.com',
      phone: '1',
    })
  })
})
