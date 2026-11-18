import React, { useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { useRouter } from 'expo-router'
import { BrandMark } from '../src/components/BrandMark'
import { BrandHomeCanvas } from '../src/components/BrandHomeCanvas'
import { Card } from '../src/components/Card'
import { useAuth } from '../src/auth/AuthContext'
import { resolveWorkspace } from '../src/api/auth'
import { useTheme } from '../src/theme/ThemeProvider'
import { tenantHint } from '../src/api/tenantUrl'

export default function WorkspaceScreen() {
  const { tokens } = useTheme()
  const { setWorkspace, workspace, deniedRole } = useAuth()
  const router = useRouter()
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
      setError(e?.response?.data?.detail || e?.message || 'Tenant not found')
    } finally {
      setLoading(false)
    }
  }

  return (
    <BrandHomeCanvas>
      <View style={styles.form}>
        {deniedRole ? (
          <Card style={{ marginBottom: 16 }}>
            <Text style={{ color: tokens.danger, fontWeight: '600' }}>
              This account role is not enabled for the field app. Use the desktop CRM.
            </Text>
          </Card>
        ) : null}
        {workspace ? (
          <View style={{ marginBottom: 16 }}>
            <BrandMark
              name={workspace.applicationName || workspace.name}
              logoUrl={workspace.applicationLogoUrl}
              large
            />
          </View>
        ) : null}
        <Card>
          <Text style={[styles.label, { color: tokens.textMuted, fontFamily: tokens.fontMono }]}>
            TENANT NAME
          </Text>
          <TextInput
            value={slug}
            onChangeText={setSlug}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="acme"
            placeholderTextColor={tokens.textMuted}
            style={[
              styles.input,
              {
                color: tokens.text,
                borderColor: tokens.border,
                backgroundColor: tokens.bg,
                fontFamily: tokens.fontSans,
              },
            ]}
            accessibilityLabel="Tenant name"
          />
          <Text style={[styles.hint, { color: tokens.textMuted }]}>
            Connect to {tenantHint(slug || 'tenant')} — Sales · Pricing · Client Portal
          </Text>
          {error ? <Text style={{ color: tokens.danger, marginTop: 8 }}>{error}</Text> : null}
          <Pressable
            onPress={() => void onContinue()}
            disabled={loading || !slug.trim()}
            style={[
              styles.cta,
              { backgroundColor: tokens.primary, opacity: loading || !slug.trim() ? 0.5 : 1 },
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
    </BrandHomeCanvas>
  )
}

const styles = StyleSheet.create({
  form: { marginTop: 8 },
  label: { fontSize: 10, fontWeight: '700', letterSpacing: 1.2, marginBottom: 8 },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 14,
    fontSize: 16,
    minHeight: 48,
  },
  hint: { marginTop: 8, fontSize: 12, lineHeight: 18 },
  cta: {
    marginTop: 16,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    paddingVertical: 14,
  },
})
