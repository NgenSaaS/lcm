import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { FormField } from '../../components/forms/FormField'
import { FormActions } from '../../components/forms/FormActions'
import { Card } from '../../components/ui/Card'
import { validateUser, cloneForm, APP_ROLE_OPTIONS } from './userShared'
import { useAppStore } from '../../store/useAppStore'
import { useEffectiveRole } from '../../hooks/useEffectiveRole'
import { useIsSuperUser } from '../../hooks/useIsSuperUser'
import { canAssignSuperUser } from '../../utils/permissions'
import { useCanResetPasswords } from '../../hooks/useCanResetPasswords'

export function UserForm({
  defaultValues,
  onSubmitRecord,
  submitLabel,
  title,
  subtitle,
  accent,
  listPath = '/users',
  portalUser = false,
}) {
  const clients = useAppStore((s) => s.clients)
  const role = useEffectiveRole()
  const actorIsSuperUser = useIsSuperUser()
  const canGrantSuper = canAssignSuperUser(role, actorIsSuperUser)
  const canResetPassword = useCanResetPasswords()
  const navigate = useNavigate()
  const snapshotRef = useRef(cloneForm(defaultValues))
  const [form, setForm] = useState(() => cloneForm(defaultValues))
  const [errors, setErrors] = useState({})

  const linkedClient = portalUser
    ? (clients || []).find((c) => c.id === (defaultValues.clientId || form.clientId))
    : null

  function setField(key, value) {
    setForm((f) => {
      const next = { ...f, [key]: value }
      if (key === 'role' && value !== 'admin') next.isSuperUser = false
      return next
    })
  }

  function handleSubmit(e) {
    e.preventDefault()
    const v = validateUser(form, { portalUser, allowPasswordReset: canResetPassword })
    setErrors(v)
    if (Object.keys(v).length) return
    onSubmitRecord(form)
  }

  function reset() {
    setForm(cloneForm(snapshotRef.current))
    setErrors({})
  }

  return (
    <Card title={title} subtitle={subtitle} accent={accent}>
      <form onSubmit={handleSubmit} className="grid max-w-lg gap-4">
        {portalUser ? (
          <>
            <FormField label="Login email">
              <Input value={defaultValues.email || form.email} disabled readOnly />
            </FormField>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Email is synced from the CRM client record. Password policy: first login and every 90 days require a reset.
            </p>
            {linkedClient ? (
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Linked client: <strong>{linkedClient.companyName || linkedClient.clientName}</strong>
              </p>
            ) : null}
          </>
        ) : (
          <>
            <FormField label="Email" htmlFor="email" error={errors.email} required>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                value={form.email}
                onChange={(e) => setField('email', e.target.value)}
                error={errors.email}
              />
            </FormField>
            <FormField label="Role" htmlFor="role" error={errors.role} required>
              <Select id="role" value={form.role} onChange={(e) => setField('role', e.target.value)} error={errors.role}>
                {APP_ROLE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </FormField>
            {form.role === 'admin' && canGrantSuper ? (
              <label className="flex cursor-pointer items-start gap-3 border border-slate-200 bg-slate-50/80 p-3 text-sm dark:border-slate-600 dark:bg-slate-800/50">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-[var(--color-va-blue)]"
                  checked={Boolean(form.isSuperUser)}
                  onChange={(e) => setField('isSuperUser', e.target.checked)}
                />
                <span>
                  <span className="font-semibold text-slate-900 dark:text-white">Super user</span>
                  <span className="mt-0.5 block text-xs text-slate-600 dark:text-slate-400">
                    Grants access to Settings (appearance, branding, Brevo, demo data). Regular admins cannot open
                    Settings.
                  </span>
                </span>
              </label>
            ) : form.role === 'admin' && !canGrantSuper ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Only management or an existing super admin can grant Settings access to another admin.
              </p>
            ) : null}
          </>
        )}
        <FormField label="Display name" htmlFor="name" error={errors.name} required>
          <Input id="name" value={form.name} onChange={(e) => setField('name', e.target.value)} error={errors.name} />
        </FormField>
        {canResetPassword ? (
          <>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              As the primary super admin you can set a new password for this account (including your own and client
              portal logins). Leave blank to keep the current password.
            </p>
            <FormField label="New password" htmlFor="password" error={errors.password}>
              <Input
                id="password"
                type="password"
                autoComplete="new-password"
                value={form.password || ''}
                onChange={(e) => setField('password', e.target.value)}
                error={errors.password}
                placeholder="Min. 8 characters (optional)"
              />
            </FormField>
            <FormField label="Confirm password" htmlFor="confirmPassword" error={errors.confirmPassword}>
              <Input
                id="confirmPassword"
                type="password"
                autoComplete="new-password"
                value={form.confirmPassword || ''}
                onChange={(e) => setField('confirmPassword', e.target.value)}
                error={errors.confirmPassword}
              />
            </FormField>
          </>
        ) : null}
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-[240px] flex-1">
            <FormField label="Profile picture URL" htmlFor="avatar_url">
              <Input
                id="avatar_url"
                type="url"
                value={form.avatar_url}
                onChange={(e) => setField('avatar_url', e.target.value)}
                placeholder="https://… (optional)"
              />
            </FormField>
          </div>
          {form.avatar_url?.trim() ? (
            <div className="flex flex-col gap-1">
              <span className="text-[10px] font-semibold uppercase text-slate-500">Preview</span>
              <img
                src={form.avatar_url.trim()}
                alt=""
                className="h-14 w-14 rounded-full border border-slate-200 bg-slate-50 object-cover dark:border-slate-600 dark:bg-slate-800"
                loading="lazy"
                referrerPolicy="no-referrer"
              />
            </div>
          ) : null}
        </div>
        <FormActions
          onReset={reset}
          onCancel={() => navigate(listPath)}
        >
          <Button type="submit" variant="primary">
            {submitLabel}
          </Button>
        </FormActions>
      </form>
    </Card>
  )
}
