import React from 'react'
import { Tabs } from 'expo-router'
import { Text } from 'react-native'
import { useTheme } from '../../src/theme/ThemeProvider'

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
        tabBarInactiveTintColor: tokens.textMuted,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarLabel: ({ focused }) => <TabLabel label="Home" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="reports"
        options={{
          title: 'Reports',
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
