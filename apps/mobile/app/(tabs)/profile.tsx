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

export default function ProfileScreen() {
  const { tokens } = useTheme()
  const { user, workspace, appearance, signOut } = useAuth()
  const [bio, setBio] = useState(false)
  const [bioAvailable, setBioAvailable] = useState(false)

  React.useEffect(() => {
    void (async () => {
      setBioAvailable(await canUseBiometrics())
      setBio(await isBiometricEnabled())
    })()
  }, [])

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.bg }}
      contentContainerStyle={styles.pad}
    >
      <BrandMark
        name={workspace?.applicationName || workspace?.name}
        logoUrl={workspace?.applicationLogoUrl}
        large
      />
      <SectionHeader title="Account" subtitle={user?.email || ''} />
      <Card>
        <Text style={[styles.rowLabel, { color: tokens.textMuted }]}>Name</Text>
        <Text style={[styles.rowValue, { color: tokens.text }]}>{user?.name}</Text>
        <Text style={[styles.rowLabel, { color: tokens.textMuted, marginTop: 14 }]}>Role</Text>
        <Text style={[styles.rowValue, { color: tokens.text }]}>{user?.role}</Text>
        <Text style={[styles.rowLabel, { color: tokens.textMuted, marginTop: 14 }]}>
          Workspace
        </Text>
        <Text style={[styles.rowValue, { color: tokens.text }]}>{workspace?.slug}</Text>
      </Card>

      <SectionHeader title="Appearance" subtitle="Synced from workspace Theme Manager" />
      <Card>
        <Text style={{ color: tokens.text }}>
          Theme {appearance.themeId} · {appearance.colorMode} · {appearance.animationSpeed}
        </Text>
        {appearance.primaryOverride ? (
          <Text style={{ color: tokens.textMuted, marginTop: 8 }}>
            Primary override {appearance.primaryOverride}
          </Text>
        ) : null}
      </Card>

      {bioAvailable ? (
        <>
          <SectionHeader title="Security" subtitle="Optional biometric lock when returning" />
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
          Version {Constants.expoConfig?.version || '1.0.0'} · LCM Boss Console
        </Text>
      </Card>

      <Pressable
        onPress={() => void signOut()}
        style={[styles.signOut, { borderColor: tokens.danger }]}
        accessibilityRole="button"
      >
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
  signOut: {
    marginTop: 24,
    borderWidth: 1,
    alignItems: 'center',
    paddingVertical: 14,
    minHeight: 48,
  },
})
