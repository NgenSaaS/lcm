/**
 * Shared validation for apex marketing forms (contact + demo request).
 * Returns a map of field keys to error messages; empty object = valid.
 */

function trim(v) {
  return String(v ?? '').trim()
}

function emailError(email) {
  const e = trim(email)
  if (!e) return 'Please enter your business email.'
  if (!e.includes('@')) return 'Please enter your business email.'
  return ''
}

/**
 * @param {{ companyName?: string, contactName?: string, contactEmail?: string, message?: string }} fields
 * @returns {Record<string, string>}
 */
export function validateContactForm(fields) {
  const errors = {}
  if (!trim(fields.companyName)) {
    errors.companyName = 'Please enter your company name.'
  }
  if (!trim(fields.contactName)) {
    errors.contactName = 'Please enter your name.'
  }
  const emailErr = emailError(fields.contactEmail)
  if (emailErr) errors.contactEmail = emailErr
  if (!trim(fields.message)) {
    errors.message = 'Please enter a message.'
  }
  return errors
}

/**
 * @param {{ companyName?: string, contactName?: string, contactEmail?: string, ndaAccepted?: boolean }} fields
 * @returns {Record<string, string>}
 */
export function validateDemoForm(fields) {
  const errors = {}
  if (!trim(fields.companyName)) {
    errors.companyName = 'Please enter your company name.'
  }
  if (!trim(fields.contactName)) {
    errors.contactName = 'Please enter your name.'
  }
  const emailErr = emailError(fields.contactEmail)
  if (emailErr) errors.contactEmail = emailErr
  if (!fields.ndaAccepted) {
    errors.ndaAccepted = 'Please acknowledge the Privacy Policy to continue.'
  }
  return errors
}

/** @param {Record<string, string>} errors */
export function hasFieldErrors(errors) {
  return Object.keys(errors).length > 0
}
