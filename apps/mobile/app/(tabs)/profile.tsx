import React, { useState } from 'react'
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native'
import Constants from 'expo-constants'
import { AppIcon } from '../../src/components/AppIcon'
import { BrandMark } from '../../src/components/BrandMark'
import { Card } from '../../src/components/Card'
import { SectionHeader } from '../../src/components/SectionHeader'
import { useAuth } from '../../src/auth/AuthContext'
import { useTheme } from '../../src/theme/ThemeProvider'
import {
  isBiometricEnabled,
  setBiometricEnabled,
} from '../../src/auth/secureTokens'
import { canUseBiometrics } from '../../src/auth/biometric'
import { moduleTitle } from '../../src/auth/roles'
import { getActiveBaseUrl } from '../../src/api/client'
import { listStagedMutations, flushMutationQueue } from '../../src/offline/mutationQueue'

export default function ProfileScreen() {
  const { tokens } = useTheme()
  const { user, workspace, appearance, branding, signOut } = useAuth()
  const [bio, setBio] = useState(false)
  const [bioAvailable, setBioAvailable] = useState(false)
  const [queued, setQueued] = useState(0)

  React.useEffect(() => {
    void (async () => {
      setBioAvailable(await canUseBiometrics())
      setBio(await isBiometricEnabled())
      setQueued((await listStagedMutations()).length)
    })()
  }, [])

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.bg }}
      contentContainerStyle={styles.pad}
    >
      <BrandMark
        name={
          branding.applicationName ||
          workspace?.applicationName ||
          workspace?.name
        }
        logoUrl={branding.logoUrl || workspace?.applicationLogoUrl}
        large
      />
      <SectionHeader title="Account" subtitle={user?.email || ''} />
      <Card>
        <Text style={[styles.rowLabel, { color: tokens.textMuted }]}>Name</Text>
        <Text style={[styles.rowValue, { color: tokens.text }]}>{user?.name}</Text>
        <Text style={[styles.rowLabel, { color: tokens.textMuted, marginTop: 14 }]}>Role</Text>
        <Text style={[styles.rowValue, { color: tokens.text }]}>
          {moduleTitle(user?.role || '')} ({user?.role})
        </Text>
        <Text style={[styles.rowLabel, { color: tokens.textMuted, marginTop: 14 }]}>
          Tenant
        </Text>
        <Text style={[styles.rowValue, { color: tokens.text }]}>{workspace?.slug}</Text>
        <Text style={[styles.rowLabel, { color: tokens.textMuted, marginTop: 14 }]}>
          API target
        </Text>
        <Text style={[styles.rowValue, { color: tokens.text, fontSize: 13 }]}>
          {getActiveBaseUrl() || '—'}
        </Text>
      </Card>

      <SectionHeader title="Brand" subtitle="Injected from tenant login / shell" />
      <Card>
        <View style={styles.swatches}>
          <View style={[styles.swatch, { backgroundColor: branding.primaryColor }]} />
          <View style={[styles.swatch, { backgroundColor: branding.secondaryColor }]} />
        </View>
        <Text style={{ color: tokens.textMuted, marginTop: 8, fontSize: 12 }}>
          Primary {branding.primaryColor} · Secondary {branding.secondaryColor}
        </Text>
        <Text style={{ color: tokens.text, marginTop: 8 }}>
          Theme {appearance.themeId} · {appearance.colorMode}
        </Text>
      </Card>

      <SectionHeader title="Offline sync" subtitle="Staged writes when the network drops" />
      <Card>
        <Text style={{ color: tokens.text, fontWeight: '600' }}>
          {queued} mutation{queued === 1 ? '' : 's'} queued
        </Text>
        <Pressable
          onPress={() =>
            void flushMutationQueue().then(async () =>
              setQueued((await listStagedMutations()).length),
            )
          }
          style={{ marginTop: 12, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}
          accessibilityRole="button"
        >
          <AppIcon name="refresh" size={14} color={tokens.primary} />
          <Text style={{ color: tokens.primary, fontWeight: '700' }}>Flush queue now</Text>
        </Pressable>
      </Card>

      {bioAvailable ? (
        <>
          <SectionHeader
            title="Security"
            subtitle="Bypass multi-field login after first entry via Face ID / fingerprint"
          />
          <Card>
            <View style={styles.switchRow}>
              <Text style={{ color: tokens.text, fontWeight: '600' }}>Biometric unlock</Text>
              <Switch
                value={bio}
                onValueChange={(v) => {
                  setBio(v)
                  void setBiometricEnabled(v)
                }}
                accessibilityLabel="Biometric unlock"
              />
            </View>
          </Card>
        </>
      ) : null}

      <Card style={{ marginTop: 16 }}>
        <Text style={{ color: tokens.textMuted, fontSize: 12 }}>
          Version {Constants.expoConfig?.version || '1.0.0'} · nGenSaaS Mobile Suite
        </Text>
      </Card>

      <Pressable
        onPress={() => void signOut()}
        style={[styles.signOut, { borderColor: tokens.danger }]}
        accessibilityRole="button"
      >
        <AppIcon name="sign-out" size={16} color={tokens.danger} />
        <Text style={{ color: tokens.danger, fontWeight: '700' }}>Sign out</Text>
      </Pressable>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  pad: { padding: 16, paddingBottom: 48 },
  rowLabel: { fontSize: 10, fontWeight: '700', letterSpacing: 1.2 },
  rowValue: { fontSize: 16, fontWeight: '600', marginTop: 4 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  swatches: { flexDirection: 'row', gap: 8 },
  swatch: { width: 36, height: 36 },
  signOut: {
    marginTop: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 14,
    minHeight: 48,
  },
})
