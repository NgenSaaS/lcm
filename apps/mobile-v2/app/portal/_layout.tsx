import { Stack } from 'expo-router'
import { useTheme } from '../../src/theme/ThemeProvider'

export default function PortalStack() {
  const { tokens } = useTheme()
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: tokens.surface },
        headerTintColor: tokens.text,
        headerTitleStyle: { fontWeight: '700' },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: tokens.bg },
      }}
    >
      <Stack.Screen name="quote" options={{ headerShown: false }} />
      <Stack.Screen name="shipment" options={{ headerShown: false }} />
      <Stack.Screen name="invoice" options={{ headerShown: false }} />
    </Stack>
  )
}
