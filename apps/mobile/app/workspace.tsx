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
import { resolveWorkspace } from '../src/api/auth'
import { useTheme } from '../src/theme/ThemeProvider'
import Constants from 'expo-constants'

export default function WorkspaceScreen() {
  const { tokens } = useTheme()
  const { setWorkspace, workspace, deniedRole } = useAuth()
  const router = useRouter()
  const rootDomain =
    process.env.EXPO_PUBLIC_ROOT_DOMAIN ||
    (Constants.expoConfig?.extra as { rootDomain?: string } | undefined)?.rootDomain ||
    'exphosted.com'
  const [slug, setSlug] = useState(workspace?.slug || '')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const onContinue = async () => {
    setError('')
    setLoading(true)
    try {
      const w = await resolveWorkspace(slug)
      setWorkspace(w)
      router.push('/login')
    } catch (e: any) {
      setError(e?.response?.data?.detail || e?.message || 'Workspace not found')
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
        <Text style={[styles.hero, { color: tokens.text }]}>Boss Console</Text>
        <Text style={[styles.sub, { color: tokens.textMuted }]}>
          Enter your workspace slug to load branding, then sign in as Boss.
        </Text>
        {deniedRole ? (
          <Card style={{ marginBottom: 16 }}>
            <Text style={{ color: tokens.danger, fontWeight: '600' }}>
              Desktop only — this account is not a Boss role.
            </Text>
          </Card>
        ) : null}
        {workspace ? (
          <View style={{ marginBottom: 20 }}>
            <BrandMark
              name={workspace.applicationName || workspace.name}
              logoUrl={workspace.applicationLogoUrl}
              large
            />
          </View>
        ) : null}
        <Card>
          <Text style={[styles.label, { color: tokens.textMuted }]}>WORKSPACE SLUG</Text>
          <TextInput
            value={slug}
            onChangeText={setSlug}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="alpha"
            placeholderTextColor={tokens.textMuted}
            style={[
              styles.input,
              {
                color: tokens.text,
                borderColor: tokens.border,
                backgroundColor: tokens.bg,
              },
            ]}
            accessibilityLabel="Workspace slug"
          />
          <Text style={[styles.hint, { color: tokens.textMuted }]}>
            Opens as {slug || 'slug'}.{rootDomain}
          </Text>
          {error ? <Text style={{ color: tokens.danger, marginTop: 8 }}>{error}</Text> : null}
          <Pressable
            onPress={() => void onContinue()}
            disabled={loading || !slug.trim()}
            style={[
              styles.cta,
              {
                backgroundColor: tokens.primary,
                opacity: loading || !slug.trim() ? 0.5 : 1,
              },
            ]}
            accessibilityRole="button"
          >
            {loading ? (
              <ActivityIndicator color={tokens.primaryContrast} />
            ) : (
              <Text style={{ color: tokens.primaryContrast, fontWeight: '700' }}>Continue</Text>
            )}
          </Pressable>
        </Card>
      </View>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pad: { flex: 1, padding: 20, justifyContent: 'center' },
  hero: { fontSize: 32, fontWeight: '800', letterSpacing: -0.5 },
  sub: { marginTop: 8, marginBottom: 28, fontSize: 15, lineHeight: 22 },
  label: { fontSize: 10, fontWeight: '700', letterSpacing: 1.2, marginBottom: 8 },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 14,
    fontSize: 16,
    minHeight: 48,
  },
  hint: { marginTop: 8, fontSize: 12 },
  cta: {
    marginTop: 16,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    paddingVertical: 14,
  },
})
