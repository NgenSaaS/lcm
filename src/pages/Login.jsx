import { useState, useEffect } from 'react'
import { useNavigate, useLocation, Navigate, useSearchParams } from 'react-router'
import { motion } from 'framer-motion'
import { useAppStore } from '../store/useAppStore'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { FormField } from '../components/forms/FormField'
import { AppBrandMark } from '../components/branding/AppBrandMark'
import { useMarketingBrand } from '../hooks/useMarketingBrand'
import { toast } from 'sonner'
import { LoginFreightHeroDesktop, LoginFreightHeroMobile } from '../components/login/LoginFreightHero'

import { selectIsAuthenticated } from '../utils/authSession'

export function LoginPage() {
  const { name } = useMarketingBrand()
  const navigate = useNavigate()
  const location = useLocation()
  const isAuthed = useAppStore(selectIsAuthenticated)
  const authUser = useAppStore((s) => s.auth.user)
  const login = useAppStore((s) => s.login)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mfaCode, setMfaCode] = useState('')
  const [mfaToken, setMfaToken] = useState('')
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [searchParams] = useSearchParams()
  const idleLogout = searchParams.get('reason') === 'idle'

  useEffect(() => {
    if (idleLogout) {
      toast.info('Your session ended due to inactivity. Please sign in again.', { duration: 9000 })
    }
  }, [idleLogout])

  const fromLoc = location.state?.from
  const platformRequired = Boolean(location.state?.platformRequired)
  const from = fromLoc
    ? `${fromLoc.pathname || '/'}${fromLoc.search || ''}${fromLoc.hash || ''}`
    : '/dashboard'

  useEffect(() => {
    if (platformRequired) {
      toast.info('Platform admin sign-in required for the console.', { duration: 7000 })
    }
  }, [platformRequired])

  if (isAuthed && !submitting) {
    // Visiting /platform|/console without platform rights must not bounce into tenant CRM.
    if (platformRequired && !authUser?.isPlatformAdmin) {
      /* fall through to login form — PlatformAdminRoute already cleared the session */
    } else {
      const deep =
        fromLoc &&
        typeof fromLoc.pathname === 'string' &&
        fromLoc.pathname !== '/login' &&
        `${fromLoc.pathname}${fromLoc.search || ''}${fromLoc.hash || ''}`
      const dest =
        authUser?.role === 'client_portal'
          ? authUser.mustChangePassword
            ? '/portal/change-password'
            : '/portal/enquiries'
          : authUser?.isPlatformAdmin
            ? deep &&
                (String(deep).startsWith('/platform') || String(deep).startsWith('/console'))
              ? String(deep).startsWith('/console')
                ? '/platform'
                : deep
              : '/platform'
            : deep && deep !== '/' && !String(deep).startsWith('/platform')
              ? deep
              : '/dashboard'
      return <Navigate to={dest} replace />
    }
  }

  function validate() {
    const e = {}
    if (!email.trim()) e.email = 'Email is required'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) e.email = 'Invalid email'
    if (!mfaToken && !password) e.password = 'Password is required'
    if (mfaToken && !mfaCode.trim()) e.mfaCode = 'MFA code is required'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  async function onSubmit(ev) {
    ev.preventDefault()
    if (!validate()) {
      toast.error('Fix validation errors')
      return
    }
    setSubmitting(true)
    try {
      const res = await login(
        email.trim(),
        password,
        mfaToken ? { mfaToken, mfaCode: mfaCode.trim() } : {},
      )
      if (res.mfaRequired) {
        setMfaToken(res.mfaToken || '')
        toast.info('Enter your authenticator code')
        return
      }
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      const u = useAppStore.getState().auth.user
      if (platformRequired && !u?.isPlatformAdmin) {
        toast.error('This account is not a platform admin.')
        try {
          await useAppStore.getState().logout()
        } catch {
          /* ignore */
        }
        return
      }
      toast.success('Welcome back!')
      const dest =
        u?.role === 'client_portal'
          ? u.mustChangePassword
            ? '/portal/change-password'
            : '/portal/enquiries'
          : u?.isPlatformAdmin
            ? from && String(from).startsWith('/platform')
              ? from
              : '/platform'
            : from && !String(from).startsWith('/platform')
              ? from
              : '/dashboard'
      navigate(dest, { replace: true })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-svh w-full flex-col lg:grid lg:grid-cols-2">
      <LoginFreightHeroMobile appName={name} />

      <div className="relative flex flex-1 flex-col bg-white dark:bg-[#0f1117]">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.35] dark:opacity-20"
          style={{
            backgroundImage:
              'linear-gradient(135deg, var(--color-va-blue-soft) 0%, transparent 45%), linear-gradient(225deg, rgba(220,38,38,0.06) 0%, transparent 40%)',
          }}
          aria-hidden
        />

        <div className="absolute left-6 top-6 z-10 sm:left-8 sm:top-8 lg:left-10 lg:top-10">
          <AppBrandMark size="loginCorner" showName={false} />
        </div>

        <div className="relative flex flex-1 flex-col justify-center px-6 py-10 pt-24 sm:px-12 lg:px-16 xl:px-24">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: 'easeOut' }}
            className="mx-auto w-full max-w-md"
          >
            <div className="login-brand-colors mb-8">
              <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
                <span className="text-[var(--color-va-brand-word-1)]">Welcome</span>
                <span className="text-[var(--color-va-brand-word-2)]"> back</span>
              </h2>
              <p className="mt-2 text-sm font-medium leading-snug">
                <span className="text-[var(--color-va-brand-word-1)]">Sign in to your staff CRM </span>
                <span className="text-[var(--color-va-brand-word-2)]">or client portal account.</span>
              </p>
            </div>

            <form onSubmit={onSubmit} className="space-y-5">
              <FormField label="Email address" htmlFor="email" error={errors.email} required>
                <Input
                  id="email"
                  type="email"
                  autoComplete="username"
                  placeholder="you@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  error={errors.email}
                  className="py-3"
                />
              </FormField>
              <FormField label="Password" htmlFor="password" error={errors.password} required={!mfaToken}>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  error={errors.password}
                  className="py-3"
                  disabled={Boolean(mfaToken)}
                />
              </FormField>
              {mfaToken ? (
                <FormField label="Authenticator code" htmlFor="mfaCode" error={errors.mfaCode} required>
                  <Input
                    id="mfaCode"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="6-digit code"
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    error={errors.mfaCode}
                    className="py-3"
                  />
                </FormField>
              ) : null}

              <Button
                type="submit"
                variant="primary"
                disabled={submitting}
                className="mt-2 w-full py-3 text-base"
              >
                {submitting ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>

          </motion.div>
        </div>

        <p className="relative px-6 pb-6 text-center text-[10px] text-slate-400 lg:px-16 lg:text-left">
          © {new Date().getFullYear()} {name}
        </p>
      </div>

      <LoginFreightHeroDesktop appName={name} />
    </div>
  )
}
