import React from 'react'
import { Redirect } from 'expo-router'
import { useAuth } from '../../src/auth/AuthContext'
import { primaryModule } from '../../src/auth/roles'

/** Role-aware home redirect into the primary module tab. */
export default function TabsIndex() {
  const { user } = useAuth()
  if (!user) return <Redirect href="/workspace" />
  const home = primaryModule(user.role)
  if (home === 'sales') return <Redirect href="/(tabs)/sales" />
  if (home === 'pricing') return <Redirect href="/(tabs)/pricing" />
  if (home === 'client') return <Redirect href="/(tabs)/client" />
  return <Redirect href="/(tabs)/boss" />
}
