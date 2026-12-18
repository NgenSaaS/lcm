import { Stack } from 'expo-router'
import { useTheme } from '../../../src/theme/ThemeProvider'

export default function ShipmentLayout() {
  const { tokens } = useTheme()
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: tokens.surface },
        headerTintColor: tokens.text,
        headerShadowVisible: false,
        contentStyle: { backgroundColor: tokens.bg },
      }}
    >
      <Stack.Screen name="[id]" options={{ title: 'Shipment' }} />
    </Stack>
  )
}
