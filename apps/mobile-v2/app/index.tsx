import { Redirect } from 'expo-router'
import { useAuth } from '../src/auth/AuthContext'
import { homeHref } from '../src/auth/roles'

export default function Index() {
  const { ready, user } = useAuth()
  if (!ready) return null
  if (!user) return <Redirect href="/workspace" />
  return <Redirect href={homeHref(user.role)} />
}
