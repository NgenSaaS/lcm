import { Stack } from 'expo-router'
import { useTheme } from '../../../src/theme/ThemeProvider'

export default function QuoteLayout() {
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
      <Stack.Screen name="[id]" options={{ title: 'Quote' }} />
    </Stack>
  )
}
