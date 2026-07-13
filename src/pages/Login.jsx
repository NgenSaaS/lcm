import { useState, useEffect } from 'react'
import { useNavigate, useLocation, Navigate, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useAppStore } from '../store/useAppStore'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { FormField } from '../components/forms/FormField'
import { AppBrandMark } from '../components/branding/AppBrandMark'
import { useAppBranding } from '../hooks/useAppBranding'
import { toast } from 'sonner'
import { LoginFreightHeroDesktop, LoginFreightHeroMobile } from '../components/login/LoginFreightHero'
import { isApiMode } from '../services/apiMode'
import { apiOAuthProviders, oauthStartUrl } from '../services/crmApi'

export function LoginPage() {
  const { name } = useAppBranding()
  const navigate = useNavigate()
  const location = useLocation()
  const token = useAppStore((s) => s.auth.token)
  const authUser = useAppStore((s) => s.auth.user)
  const login = useAppStore((s) => s.login)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [oauthProviders, setOauthProviders] = useState([])
  const [searchParams] = useSearchParams()
  const idleLogout = searchParams.get('reason') === 'idle'

  useEffect(() => {
    if (idleLogout) {
      toast.info('Your session ended due to inactivity. Please sign in again.', { duration: 9000 })
    }
  }, [idleLogout])

  useEffect(() => {
    if (!isApiMode()) return
    apiOAuthProviders()
      .then(setOauthProviders)
      .catch(() => setOauthProviders([]))
  }, [])

  const fromLoc = location.state?.from
  const from = fromLoc
    ? `${fromLoc.pathname || '/'}${fromLoc.search || ''}${fromLoc.hash || ''}`
    : '/dashboard'

  if (token) {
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
        : deep && deep !== '/'
          ? deep
          : '/dashboard'
    return <Navigate to={dest} replace />
  }

  function validate() {
    const e = {}
    if (!email.trim()) e.email = 'Email is required'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) e.email = 'Invalid email'
    if (!password) e.password = 'Password is required'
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
      const res = await login(email.trim(), password)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success('Welcome back!')
      const u = useAppStore.getState().auth.user
      const dest =
        u?.role === 'client_portal'
          ? u.mustChangePassword
            ? '/portal/change-password'
            : '/portal/enquiries'
          : from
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
              <FormField label="Password" htmlFor="password" error={errors.password} required>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  error={errors.password}
                  className="py-3"
                />
              </FormField>

              <Button
                type="submit"
                variant="primary"
                disabled={submitting}
                className="mt-2 w-full py-3 text-base"
              >
                {submitting ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>

            {oauthProviders.length > 0 ? (
              <div className="mt-6 space-y-3">
                <p className="text-center text-xs font-medium uppercase tracking-wide text-slate-500">
                  Or continue with
                </p>
                {oauthProviders.map((p) => (
                  <Button
                    key={p.id}
                    type="button"
                    variant="outline"
                    className="w-full py-3"
                    onClick={() => {
                      const returnTo = `${window.location.origin}/login/oauth-callback`
                      window.location.href = oauthStartUrl(p.id, returnTo)
                    }}
                  >
                    {p.label}
                  </Button>
                ))}
              </div>
            ) : null}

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
