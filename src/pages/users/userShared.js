export const APP_ROLE_OPTIONS = [
  { value: 'admin', label: 'Admin — full CRM (Settings only if super user)' },
  { value: 'sales', label: 'Sales — clients, enquiries, quotations, invoices' },
  { value: 'pricing', label: 'Pricing — assigned enquiries & pricing only' },
  { value: 'boss', label: 'Boss — same access as admin (full CRM + reports)' },
]

/** @deprecated use APP_ROLE_OPTIONS — client portal users are auto-created with clients */
export const ROLE_OPTIONS = [
  ...APP_ROLE_OPTIONS,
  { value: 'client_portal', label: 'Client portal (auto-created with client)' },
]

export function emptyUser() {
  return {
    email: '',
    name: '',
    role: 'sales',
    avatar_url: '',
    clientId: '',
    isSuperUser: false,
    password: '',
    confirmPassword: '',
  }
}

export function validateUser(form, { portalUser = false, allowPasswordReset = false } = {}) {
  const errors = {}
  if (!portalUser) {
    if (!form.email?.trim()) errors.email = 'Email is required'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) errors.email = 'Invalid email'
    if (!form.role) errors.role = 'Role is required'
    if (form.isSuperUser && form.role !== 'admin') {
      errors.role = 'Super user applies only to Admin role'
    }
  }
  if (!form.name?.trim()) errors.name = 'Name is required'
  if (allowPasswordReset) {
    const pw = form.password?.trim()
    const cp = form.confirmPassword?.trim()
    if (pw || cp) {
      const problems = passwordProblems(form.password || '')
      if (problems.length) errors.password = problems.join('. ')
      if (pw !== cp) errors.confirmPassword = 'Passwords do not match'
    }
  }
  return errors
}

/** Mirrors the server password policy (lcm_auth::password_policy_ok). */
export function passwordProblems(pw, minLength = 12) {
  const out = []
  if (pw.length < minLength) out.push(`At least ${minLength} characters`)
  if (!/[A-Z]/.test(pw)) out.push('one uppercase letter')
  if (!/[0-9]/.test(pw)) out.push('one number')
  if (!/[!@#$%^&*()\-_=+[\]{}|;:,.<>?]/.test(pw)) out.push('one special character')
  return out
}

export function cloneForm(obj) {
  return JSON.parse(JSON.stringify(obj))
}

export function isClientPortalUser(user) {
  return user?.role === 'client_portal'
}
