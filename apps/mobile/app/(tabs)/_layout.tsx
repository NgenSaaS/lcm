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
import { AppIcon, AppIconName } from '../../src/components/AppIcon'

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

function tabIcon(name: AppIconName) {
  return function TabBarGlyph({ color, size }: { color: string | object; size: number }) {
    return <AppIcon name={name} color={String(color)} size={size} />
  }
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
        tabBarInactiveTintColor: tokens.icon,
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
          tabBarIcon: tabIcon('briefcase'),
        }}
      />
      <Tabs.Screen
        name="pricing"
        options={{
          title: 'Pricing',
          href: showPricing ? undefined : null,
          tabBarLabel: ({ focused }) => <TabLabel label="Pricing" focused={focused} />,
          tabBarIcon: tabIcon('tag'),
        }}
      />
      <Tabs.Screen
        name="client"
        options={{
          title: 'Portal',
          href: showClient ? undefined : null,
          tabBarLabel: ({ focused }) => <TabLabel label="Portal" focused={focused} />,
          tabBarIcon: tabIcon('truck'),
        }}
      />
      <Tabs.Screen
        name="boss"
        options={{
          title: 'Boss',
          href: showBoss ? undefined : null,
          tabBarLabel: ({ focused }) => <TabLabel label="Boss" focused={focused} />,
          tabBarIcon: tabIcon('line-chart'),
        }}
      />
      <Tabs.Screen
        name="reports"
        options={{
          title: 'Reports',
          href: showBoss ? undefined : null,
          tabBarLabel: ({ focused }) => <TabLabel label="Reports" focused={focused} />,
          tabBarIcon: tabIcon('bar-chart'),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarLabel: ({ focused }) => <TabLabel label="Profile" focused={focused} />,
          tabBarIcon: tabIcon('user'),
        }}
      />
    </Tabs>
  )
}
