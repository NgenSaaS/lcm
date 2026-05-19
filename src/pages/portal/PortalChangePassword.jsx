import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAppStore } from '../../store/useAppStore'
import { apiChangePassword } from '../../services/crmApi'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import { Button } from '../../components/ui/Button'
import { FormField } from '../../components/forms/FormField'
import { AppBrandMark } from '../../components/branding/AppBrandMark'
import { toast } from 'sonner'

export function PortalChangePassword() {
  const navigate = useNavigate()
  const user = useAppStore((s) => s.auth.user)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)

  function validate() {
    const e = {}
    if (!currentPassword) e.currentPassword = 'Required'
    if (!newPassword || newPassword.length < 8) e.newPassword = 'At least 8 characters'
    if (newPassword !== confirmPassword) e.confirmPassword = 'Passwords must match'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  async function onSubmit(ev) {
    ev.preventDefault()
    if (!validate()) return
    setBusy(true)
    try {
      const me = await apiChangePassword(currentPassword, newPassword)
      useAppStore.setState((s) => ({
        auth: {
          ...s.auth,
          user: {
            ...s.auth.user,
            mustChangePassword: Boolean(me.mustChangePassword),
          },
        },
      }))
      toast.success('Password updated')
      navigate('/portal/enquiries', { replace: true })
    } catch (e) {
      const d = e?.response?.data?.detail
      toast.error(typeof d === 'string' ? d : e?.message || 'Could not update password')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="va-canvas flex min-h-svh items-center justify-center p-4">
      <div className="w-full max-w-md space-y-4">
        <div className="flex justify-center">
          <AppBrandMark size="login" />
        </div>
        <Card
          title="Set a new password"
          subtitle={
            user?.mustChangePassword
              ? 'Your temporary password must be changed before you can use the portal. Passwords expire every 90 days.'
              : 'Your password has expired. Choose a new password to continue.'
          }
          accent="from-[var(--color-va-blue)] to-slate-800"
        >
          <form onSubmit={onSubmit} className="space-y-4">
            <FormField label="Current password" htmlFor="current" error={errors.currentPassword} required>
              <Input
                id="current"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                error={errors.currentPassword}
              />
            </FormField>
            <FormField label="New password" htmlFor="new" error={errors.newPassword} required>
              <Input
                id="new"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                error={errors.newPassword}
              />
            </FormField>
            <FormField label="Confirm new password" htmlFor="confirm" error={errors.confirmPassword} required>
              <Input
                id="confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                error={errors.confirmPassword}
              />
            </FormField>
            <Button type="submit" variant="primary" className="w-full" disabled={busy}>
              {busy ? 'Saving…' : 'Update password'}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  )
}
