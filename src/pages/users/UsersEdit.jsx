import { useEffect, useMemo } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAppStore } from '../../store/useAppStore'
import { UserForm } from './UserForm'
import { cloneForm, isClientPortalUser } from './userShared'
import { toast } from 'sonner'

export function UsersEdit() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const tab = searchParams.get('tab')
  const listPath = tab === 'client' ? '/users?tab=client' : '/users'
  const user = useAppStore((s) => s.users.find((u) => u.id === id))
  const updateUser = useAppStore((s) => s.updateUser)

  const defaults = useMemo(
    () =>
      user
        ? {
            email: user.email,
            name: user.name,
            role: user.role,
            isSuperUser: Boolean(user.isSuperUser),
            avatar_url: user.avatar_url ?? '',
            clientId: user.clientId ?? '',
          }
        : null,
    [user],
  )

  useEffect(() => {
    if (!user) navigate('/users', { replace: true })
  }, [user, navigate])

  function handleSubmit(form) {
    void (async () => {
      try {
        await updateUser(id, form)
        toast.success('User updated')
        navigate(listPath, { replace: true })
      } catch (e) {
        const d = e?.response?.data?.detail
        toast.error(typeof d === 'string' ? d : e?.message || 'Could not update user')
      }
    })()
  }

  if (!defaults) return null

  const portalUser = isClientPortalUser(user)

  return (
    <div className="app-page space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
          {portalUser ? 'Edit client user' : 'Edit app user'}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {portalUser
            ? 'Login email is managed on the client record. You can update display name and avatar here.'
            : 'Changing role takes effect on next login.'}
        </p>
      </div>
      <UserForm
        key={id}
        defaultValues={cloneForm(defaults)}
        onSubmitRecord={handleSubmit}
        submitLabel="Save user"
        title="Edit user"
        subtitle={portalUser ? 'Client portal profile' : 'Update profile and role.'}
        accent="from-indigo-600 to-violet-700"
        listPath={listPath}
        portalUser={portalUser}
      />
    </div>
  )
}
