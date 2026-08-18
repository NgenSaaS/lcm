import React from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { Stack, useRouter, useSegments } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider, useAuth } from '../src/auth/AuthContext'
import { ThemeProvider } from '../src/theme/ThemeProvider'
import { useTheme } from '../src/theme/ThemeProvider'
import { ErrorBoundary } from '../src/components/ErrorBoundary'
import { AppIcon } from '../src/components/AppIcon'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1 },
  },
})

function RootNavigator() {
  const { ready, user, locked, unlock, appearance, setAppearance } = useAuth()
  const segments = useSegments()
  const router = useRouter()

  React.useEffect(() => {
    if (!ready) return
    const inAuth = segments[0] === 'workspace' || segments[0] === 'login'
    if (!user && !inAuth) {
      router.replace('/workspace')
    } else if (user && inAuth) {
      router.replace('/(tabs)')
    }
  }, [ready, user, segments, router])

  if (!ready) {
    return (
      <ThemeProvider appearance={appearance} onAppearanceChange={setAppearance}>
        <BootSplash />
      </ThemeProvider>
    )
  }

  if (locked && user) {
    return (
      <ThemeProvider appearance={appearance} onAppearanceChange={setAppearance}>
        <LockScreen onUnlock={() => void unlock()} />
      </ThemeProvider>
    )
  }

  return (
    <ThemeProvider appearance={appearance} onAppearanceChange={setAppearance}>
      <ThemedStack />
    </ThemeProvider>
  )
}

function BootSplash() {
  const { tokens } = useTheme()
  return (
    <View style={[styles.center, { backgroundColor: tokens.bg }]}>
      <ActivityIndicator color={tokens.primary} />
    </View>
  )
}

function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  const { tokens } = useTheme()
  return (
    <View style={[styles.center, { backgroundColor: tokens.bg }]}>
      <AppIcon name="lock" size={28} color={tokens.primary} />
      <Text style={[styles.lockTitle, { color: tokens.text }]}>nGenSaaS locked</Text>
      <Pressable
        onPress={onUnlock}
        style={[styles.unlockBtn, { backgroundColor: tokens.primary, borderRadius: tokens.radius }]}
        accessibilityRole="button"
      >
        <Text style={{ color: tokens.primaryContrast, fontWeight: '700' }}>
          Unlock with biometrics
        </Text>
      </Pressable>
    </View>
  )
}

function ThemedStack() {
  const { tokens, isDark } = useTheme()
  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: tokens.surface },
          headerTintColor: tokens.text,
          headerTitleStyle: { fontWeight: '700' },
          contentStyle: { backgroundColor: tokens.bg },
          headerShadowVisible: false,
        }}
      >
        <Stack.Screen name="workspace" options={{ title: 'Tenant' }} />
        <Stack.Screen name="login" options={{ title: 'Sign in' }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="report/[preset]" options={{ title: 'Report' }} />
      </Stack>
    </>
  )
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <RootNavigator />
          </AuthProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </GestureHandlerRootView>
  )
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  lockTitle: { fontSize: 18, fontWeight: '700' },
  unlockBtn: { paddingHorizontal: 24, paddingVertical: 14, minHeight: 48 },
})
