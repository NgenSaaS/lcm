import 'react-native-gesture-handler'
import React from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { Stack, useRouter, useSegments } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import * as SplashScreen from 'expo-splash-screen'
import { useFonts } from 'expo-font'
import {
  IBMPlexSans_400Regular,
  IBMPlexSans_500Medium,
  IBMPlexSans_700Bold,
} from '@expo-google-fonts/ibm-plex-sans'
import {
  IBMPlexMono_400Regular,
  IBMPlexMono_500Medium,
} from '@expo-google-fonts/ibm-plex-mono'
import { AuthProvider, useAuth } from '../src/auth/AuthContext'
import { ThemeProvider, useTheme } from '../src/theme/ThemeProvider'
import { ErrorBoundary } from '../src/components/ErrorBoundary'
import { BrandHomeCanvas } from '../src/components/BrandHomeCanvas'
import { homeHref } from '../src/auth/roles'

void SplashScreen.preventAutoHideAsync().catch(() => undefined)

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1 },
  },
})

function RootNavigator() {
  const { ready, user, locked, unlock, appearance, setAppearance } = useAuth()
  const segments = useSegments()
  const router = useRouter()
  const [fontsLoaded] = useFonts({
    IBMPlexSans_400Regular,
    IBMPlexSans_500Medium,
    IBMPlexSans_700Bold,
    IBMPlexMono_400Regular,
    IBMPlexMono_500Medium,
  })

  React.useEffect(() => {
    if (!ready) return
    const root = String(segments[0] || '')
    const inAuth = root === 'workspace' || root === 'login'
    const onPassword = root === 'change-password'
    if (!user && !inAuth) {
      router.replace('/workspace')
    } else if (user && user.mustChangePassword && !onPassword) {
      router.replace('/change-password')
    } else if (user && !user.mustChangePassword && (inAuth || onPassword)) {
      router.replace(homeHref(user.role))
    }
  }, [ready, user, segments, router])

  React.useEffect(() => {
    if (ready && fontsLoaded) void SplashScreen.hideAsync().catch(() => undefined)
  }, [ready, fontsLoaded])

  React.useEffect(() => {
    const t = setTimeout(() => {
      void SplashScreen.hideAsync().catch(() => undefined)
    }, 4000)
    return () => clearTimeout(t)
  }, [])

  return (
    <ThemeProvider appearance={appearance} onAppearanceChange={setAppearance}>
      <ThemedStack />
      {!ready || !fontsLoaded ? (
        <View style={styles.overlay} pointerEvents="auto">
          <BootSplash />
        </View>
      ) : null}
      {ready && locked && user ? (
        <View style={styles.overlay} pointerEvents="auto">
          <LockScreen onUnlock={() => void unlock()} />
        </View>
      ) : null}
    </ThemeProvider>
  )
}

function BootSplash() {
  return <BrandHomeCanvas />
}

function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  const { tokens } = useTheme()
  return (
    <BrandHomeCanvas>
      <View style={styles.lockCard}>
        <Text style={[styles.lockTitle, { color: tokens.text, fontFamily: tokens.fontSansBold }]}>
          NgenSaaS locked
        </Text>
        <Pressable
          onPress={onUnlock}
          style={[styles.unlockBtn, { backgroundColor: tokens.primary }]}
          accessibilityRole="button"
        >
          <Text style={{ color: tokens.primaryContrast, fontWeight: '700' }}>Unlock with biometrics</Text>
        </Pressable>
      </View>
    </BrandHomeCanvas>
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
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="workspace" options={{ headerShown: false }} />
        <Stack.Screen name="login" options={{ headerShown: false }} />
        <Stack.Screen name="change-password" options={{ title: 'Change password' }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="client" options={{ headerShown: false }} />
        <Stack.Screen name="enquiry" options={{ headerShown: false }} />
        <Stack.Screen name="quote" options={{ headerShown: false }} />
        <Stack.Screen name="invoice" options={{ headerShown: false }} />
        <Stack.Screen name="portal" options={{ headerShown: false }} />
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
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 50 },
  lockCard: { gap: 16, marginTop: 24 },
  lockTitle: { fontSize: 18, fontWeight: '700', textAlign: 'center' },
  unlockBtn: { paddingHorizontal: 24, paddingVertical: 14, minHeight: 48, alignItems: 'center' },
})
