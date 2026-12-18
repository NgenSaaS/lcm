import React from 'react'
import { Tabs, Redirect } from 'expo-router'
import { Text } from 'react-native'
import { useTheme } from '../../src/theme/ThemeProvider'
import { useAuth } from '../../src/auth/AuthContext'
import { AppIcon, AppIconName } from '../../src/components/AppIcon'
import { normalizeRole, tabInitialRoute } from '../../src/auth/roles'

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

export default function TabsLayout() {
  const { tokens } = useTheme()
  const { user } = useAuth()
  const role = normalizeRole(user?.role || '')

  if (!user) return <Redirect href="/workspace" />

  const showSales = role === 'sales'
  const showPricing = role === 'pricing'
  const showPortal = role === 'client_portal'
  const initial = tabInitialRoute(role)

  return (
    <Tabs
      initialRouteName={initial}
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
        name="home"
        options={{
          title: 'Home',
          href: showSales ? undefined : null,
          tabBarLabel: ({ focused }) => <TabLabel label="Home" focused={focused} />,
          tabBarIcon: tabIcon('home'),
        }}
      />
      <Tabs.Screen
        name="clients"
        options={{
          title: 'Clients',
          href: showSales ? undefined : null,
          tabBarLabel: ({ focused }) => <TabLabel label="Clients" focused={focused} />,
          tabBarIcon: tabIcon('building'),
        }}
      />
      <Tabs.Screen
        name="enquiries"
        options={{
          title: 'Enquiries',
          href: showSales ? undefined : null,
          tabBarLabel: ({ focused }) => <TabLabel label="Enquiries" focused={focused} />,
          tabBarIcon: tabIcon('briefcase'),
        }}
      />
      <Tabs.Screen
        name="documents"
        options={{
          title: 'Documents',
          href: showSales ? undefined : null,
          tabBarLabel: ({ focused }) => <TabLabel label="Documents" focused={focused} />,
          tabBarIcon: tabIcon('file-text'),
        }}
      />
      <Tabs.Screen
        name="inbox"
        options={{
          title: 'Inbox',
          href: showPricing ? undefined : null,
          tabBarLabel: ({ focused }) => <TabLabel label="Inbox" focused={focused} />,
          tabBarIcon: tabIcon('inbox'),
        }}
      />
      <Tabs.Screen
        name="quotes"
        options={{
          title: 'Quotes',
          href: showPortal ? undefined : null,
          tabBarLabel: ({ focused }) => <TabLabel label="Quotes" focused={focused} />,
          tabBarIcon: tabIcon('file-text-o'),
        }}
      />
      <Tabs.Screen
        name="shipments"
        options={{
          title: 'Shipments',
          href: showPortal ? undefined : null,
          tabBarLabel: ({ focused }) => <TabLabel label="Shipments" focused={focused} />,
          tabBarIcon: tabIcon('ship'),
        }}
      />
      <Tabs.Screen
        name="invoices"
        options={{
          title: 'Invoices',
          href: showPortal ? undefined : null,
          tabBarLabel: ({ focused }) => <TabLabel label="Invoices" focused={focused} />,
          tabBarIcon: tabIcon('file-text'),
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
