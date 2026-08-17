import React from 'react'
import { Tabs, Redirect } from 'expo-router'
import { Text } from 'react-native'
import { useTheme } from '../../src/theme/ThemeProvider'
import { useAuth } from '../../src/auth/AuthContext'
import {
  canAccessBoss,
  canAccessClient,
  canAccessPricing,
  canAccessSales,
  primaryModule,
} from '../../src/auth/roles'

function TabLabel({ label, focused }: { label: string; focused: boolean }) {
  const { tokens } = useTheme()
  return (
    <Text
      style={{
        fontSize: 11,
        fontWeight: focused ? '700' : '500',
        color: focused ? tokens.primary : tokens.textMuted,
      }}
    >
      {label}
    </Text>
  )
}

export default function TabsLayout() {
  const { tokens } = useTheme()
  const { user } = useAuth()
  const role = user?.role || ''

  if (!user) return <Redirect href="/workspace" />

  const showSales = canAccessSales(role)
  const showPricing = canAccessPricing(role)
  const showBoss = canAccessBoss(role)
  const showClient = canAccessClient(role)
  const home = primaryModule(role)

  return (
    <Tabs
      initialRouteName={
        home === 'sales'
          ? 'sales'
          : home === 'pricing'
            ? 'pricing'
            : home === 'client'
              ? 'client'
              : 'boss'
      }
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
        tabBarInactiveTintColor: tokens.textMuted,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          href: null,
          title: 'Home',
        }}
      />
      <Tabs.Screen
        name="sales"
        options={{
          title: 'Sales',
          href: showSales ? undefined : null,
          tabBarLabel: ({ focused }) => <TabLabel label="Sales" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="pricing"
        options={{
          title: 'Pricing',
          href: showPricing ? undefined : null,
          tabBarLabel: ({ focused }) => <TabLabel label="Pricing" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="client"
        options={{
          title: 'Portal',
          href: showClient ? undefined : null,
          tabBarLabel: ({ focused }) => <TabLabel label="Portal" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="boss"
        options={{
          title: 'Boss',
          href: showBoss ? undefined : null,
          tabBarLabel: ({ focused }) => <TabLabel label="Boss" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="reports"
        options={{
          title: 'Reports',
          href: showBoss ? undefined : null,
          tabBarLabel: ({ focused }) => <TabLabel label="Reports" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarLabel: ({ focused }) => <TabLabel label="Profile" focused={focused} />,
        }}
      />
    </Tabs>
  )
}
