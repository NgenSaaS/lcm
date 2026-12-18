import { Stack } from 'expo-router'
import { useTheme } from '../../src/theme/ThemeProvider'

export default function QuoteStack() {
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
      <Stack.Screen name="new" options={{ title: 'New quote' }} />
      <Stack.Screen name="[id]" options={{ title: 'Quote' }} />
    </Stack>
  )
}
