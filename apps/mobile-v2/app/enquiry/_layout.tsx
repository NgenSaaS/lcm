import { Stack } from 'expo-router'
import { useTheme } from '../../src/theme/ThemeProvider'

export default function EnquiryStack() {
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
      <Stack.Screen name="[id]" options={{ title: 'Enquiry' }} />
      <Stack.Screen name="price" options={{ headerShown: false }} />
    </Stack>
  )
}
