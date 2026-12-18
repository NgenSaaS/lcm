import React, { useState } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useRouter } from 'expo-router'
import { BrandMark } from '../src/components/BrandMark'
import { Card } from '../src/components/Card'
import { useAuth } from '../src/auth/AuthContext'
import { useTheme } from '../src/theme/ThemeProvider'

export default function LoginScreen() {
  const { tokens } = useTheme()
  const { workspace, signIn, branding } = useAuth()
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mfaCode, setMfaCode] = useState('')
  const [mfaToken, setMfaToken] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  React.useEffect(() => {
    if (!workspace) router.replace('/workspace')
  }, [workspace, router])

  const onSubmit = async () => {
    setError('')
    setLoading(true)
    try {
      const result = await signIn(
        email.trim(),
        password,
        mfaToken ? { code: mfaCode.trim(), token: mfaToken } : undefined,
      )
      if (result.mfaRequired && result.mfaToken) {
        setMfaToken(result.mfaToken)
        return
      }
      router.replace('/(tabs)')
    } catch (e: any) {
      setError(e?.response?.data?.detail || e?.message || 'Sign in failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { backgroundColor: tokens.bg }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.pad}>
        <BrandMark
          name={
            branding.applicationName ||
            workspace?.applicationName ||
            workspace?.name
          }
          logoUrl={branding.logoUrl || workspace?.applicationLogoUrl}
          large
        />
        <Text style={[styles.sub, { color: tokens.textMuted }]}>
          Sign in to {workspace?.slug} — Sales, Pricing, Client Portal, or Boss Console
        </Text>
        <Card style={{ marginTop: 20 }}>
          {!mfaToken ? (
            <>
              <Text style={[styles.label, { color: tokens.textMuted }]}>EMAIL</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                keyboardType="email-address"
                autoComplete="email"
                placeholder="you@company.com"
                placeholderTextColor={tokens.textMuted}
                style={[styles.input, inputStyle(tokens)]}
                accessibilityLabel="Email"
              />
              <Text style={[styles.label, { color: tokens.textMuted, marginTop: 14 }]}>
                PASSWORD
              </Text>
              <TextInput
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                placeholder="••••••••"
                placeholderTextColor={tokens.textMuted}
                style={[styles.input, inputStyle(tokens)]}
                accessibilityLabel="Password"
              />
            </>
          ) : (
            <>
              <Text style={{ color: tokens.text, marginBottom: 12, fontWeight: '600' }}>
                Enter your MFA code
              </Text>
              <TextInput
                value={mfaCode}
                onChangeText={setMfaCode}
                keyboardType="number-pad"
                placeholder="123456"
                placeholderTextColor={tokens.textMuted}
                style={[styles.input, inputStyle(tokens)]}
                accessibilityLabel="MFA code"
              />
            </>
          )}
          {error ? <Text style={{ color: tokens.danger, marginTop: 10 }}>{error}</Text> : null}
          <Pressable
            onPress={() => void onSubmit()}
            disabled={loading}
            style={[
              styles.cta,
              { backgroundColor: tokens.primary, opacity: loading ? 0.6 : 1 },
            ]}
            accessibilityRole="button"
          >
            {loading ? (
              <ActivityIndicator color={tokens.primaryContrast} />
            ) : (
              <Text style={{ color: tokens.primaryContrast, fontWeight: '700' }}>
                {mfaToken ? 'Verify' : 'Sign in'}
              </Text>
            )}
          </Pressable>
          <Pressable onPress={() => router.back()} style={{ marginTop: 14, minHeight: 44 }}>
            <Text style={{ color: tokens.textMuted }}>Change tenant</Text>
          </Pressable>
        </Card>
      </View>
    </KeyboardAvoidingView>
  )
}

function inputStyle(tokens: { text: string; border: string; bg: string }) {
  return {
    color: tokens.text,
    borderColor: tokens.border,
    backgroundColor: tokens.bg,
  }
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pad: { flex: 1, padding: 20, justifyContent: 'center' },
  sub: { marginTop: 12, fontSize: 14, lineHeight: 20 },
  label: { fontSize: 10, fontWeight: '700', letterSpacing: 1.2, marginBottom: 8 },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 14,
    fontSize: 16,
    minHeight: 48,
  },
  cta: {
    marginTop: 18,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    paddingVertical: 14,
  },
})
