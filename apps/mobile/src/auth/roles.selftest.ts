import assert from 'node:assert/strict'
import {
  normalizeRole,
  canAccessSales,
  canAccessPricing,
  canAccessBoss,
  canAccessClient,
  primaryModule,
} from './roles'

assert.equal(normalizeRole('Client Portal'), 'client_portal')
assert.equal(normalizeRole('shipper'), 'client_portal')
assert.equal(canAccessSales('sales'), true)
assert.equal(canAccessSales('pricing'), false)
assert.equal(canAccessPricing('pricing'), true)
assert.equal(canAccessBoss('boss'), true)
assert.equal(canAccessBoss('sales'), false)
assert.equal(canAccessClient('client_portal'), true)
assert.equal(primaryModule('sales'), 'sales')
assert.equal(primaryModule('boss'), 'boss')

console.log('roles.selftest ok')
