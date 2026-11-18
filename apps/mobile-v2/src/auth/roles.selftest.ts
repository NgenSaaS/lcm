import assert from 'node:assert/strict'
import { normalizeRole, isFieldRole, homeHref, moduleTitle } from './roles'

assert.equal(normalizeRole('Client Portal'), 'client_portal')
assert.equal(normalizeRole('shipper'), 'client_portal')
assert.equal(isFieldRole('sales'), true)
assert.equal(isFieldRole('pricing'), true)
assert.equal(isFieldRole('client_portal'), true)
assert.equal(isFieldRole('boss'), false)
assert.equal(isFieldRole('admin'), false)
assert.equal(homeHref('sales'), '/(tabs)/home')
assert.equal(homeHref('pricing'), '/(tabs)/inbox')
assert.equal(homeHref('client_portal'), '/(tabs)/quotes')
assert.equal(moduleTitle('sales'), 'Sales')

console.log('roles.selftest ok')
