import React from 'react'
import { Text } from 'react-native'
import { Redirect, Tabs } from 'expo-router'
import { useTheme } from '../theme/ThemeProvider'
import { useAuth } from '../auth/AuthContext'
import { AppIcon, AppIconName } from './AppIcon'
import { homeHref, normalizeRole } from '../auth/roles'

function TabLabel({ label, focused }: { label: string; focused: boolean }) {
  const { tokens } = useTheme()
  return (
    <Text
      style={{
        fontSize: 11,
        fontWeight: focused ? '700' : '500',
        color: focused ? tokens.primary : tokens.textMuted,
        fontFamily: tokens.fontSans,
      }}
    >
      {label}
    </Text>
  )
}

function tabIcon(name: AppIconName) {
  return function TabBarGlyph({ color, size }: { color: string | object; size: number }) {
    return <AppIcon name={name} color={String(color)} size={size} />
  }
}

export type RoleTab = {
  name: string
  title: string
  icon: AppIconName
}

export function RoleTabs({
  allowedRole,
  tabs,
}: {
  allowedRole: 'sales' | 'pricing' | 'client_portal'
  tabs: RoleTab[]
}) {
  const { tokens } = useTheme()
  const { user } = useAuth()

  if (!user) return <Redirect href="/workspace" />
  if (normalizeRole(user.role) !== allowedRole) {
    return <Redirect href={homeHref(user.role)} />
  }

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: tokens.surface },
        headerTintColor: tokens.text,
        headerTitleStyle: { fontWeight: '700' },
        headerShadowVisible: false,
        tabBarStyle: {
          backgroundColor: tokens.surface,
          borderTopColor: tokens.border,
          borderTopWidth: 1,
        },
        tabBarActiveTintColor: tokens.primary,
        tabBarInactiveTintColor: tokens.icon,
      }}
    >
      {tabs.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{
            title: t.title,
            tabBarLabel: ({ focused }) => <TabLabel label={t.title} focused={focused} />,
            tabBarIcon: tabIcon(t.icon),
          }}
        />
      ))}
    </Tabs>
  )
}
