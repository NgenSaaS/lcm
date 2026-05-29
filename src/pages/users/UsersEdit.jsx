import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAppStore } from '../../store/useAppStore'
import { UserForm } from './UserForm'
import { cloneForm, isClientPortalUser } from './userShared'
import { apiFetchUser } from '../../services/crmApi'
import { isApiMode } from '../../services/apiMode'
import { Skeleton } from '../../components/ui/Skeleton'
import { toast } from 'sonner'

function mapApiUser(u) {
  if (!u) return null
  return {
    email: u.email,
    name: u.name,
    role: u.role,
    isSuperUser: u.role === 'admin' ? Boolean(u.isSuperUser ?? u.is_super_user) : false,
    avatar_url: u.avatarUrl ?? u.avatar_url ?? '',
    clientId: u.clientId ?? u.client_id ?? '',
  }
}

export function UsersEdit() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const tab = searchParams.get('tab')
  const listPath = tab === 'client' ? '/users?tab=client' : '/users'
  const storeUser = useAppStore((s) => s.users.find((u) => u.id === id))
  const updateUser = useAppStore((s) => s.updateUser)
  const [fetched, setFetched] = useState(null)
  const [loading, setLoading] = useState(false)

  const user = storeUser || fetched

  useEffect(() => {
    if (storeUser || !id || !isApiMode()) return
    setLoading(true)
    void apiFetchUser(id)
      .then((row) => setFetched({ ...row, id: row.id }))
      .catch((e) => {
        const d = e?.response?.data?.detail
        toast.error(typeof d === 'string' ? d : e?.message || 'User not found')
        navigate(listPath, { replace: true })
      })
      .finally(() => setLoading(false))
  }, [storeUser, id, listPath, navigate])

  const defaults = useMemo(() => (user ? mapApiUser(user) : null), [user])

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

  if (loading) {
    return (
      <div className="app-page space-y-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96 max-w-lg" />
      </div>
    )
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
