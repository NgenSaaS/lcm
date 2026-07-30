import React, { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Card } from '../../src/components/Card'
import { SectionHeader } from '../../src/components/SectionHeader'
import { REPORT_PRESETS, FilterSheet } from '../../src/components/FilterSheet'
import { useTheme } from '../../src/theme/ThemeProvider'
import { useAuth } from '../../src/auth/AuthContext'
import { EmptyState } from '../../src/components/EmptyState'

export default function ReportsHubScreen() {
  const { tokens } = useTheme()
  const { user } = useAuth()
  const router = useRouter()
  const [sheet, setSheet] = useState(false)
  const modules = user?.enabledModules || []
  const reportsOn = modules.length === 0 || modules.includes('reports')

  if (!reportsOn) {
    return (
      <View style={[styles.flex, { backgroundColor: tokens.bg }]}>
        <EmptyState
          title="Reports module off"
          message="Ask an admin to enable the Reports module for this workspace."
        />
      </View>
    )
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.bg }}
      contentContainerStyle={styles.pad}
      horizontal={false}
    >
      <SectionHeader
        title="Reports"
        subtitle="Snap into a preset — same analytics as the desktop CRM"
      />
      <Pressable onPress={() => setSheet(true)} style={{ marginBottom: 12, minHeight: 44 }}>
        <Text style={{ color: tokens.primary, fontWeight: '600' }}>Change default range</Text>
      </Pressable>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {REPORT_PRESETS.map((p, i) => (
          <Card
            key={p.id}
            index={i}
            onPress={() => router.push(`/reports/${p.id}`)}
            style={styles.snap}
          >
            <Text style={[styles.presetLabel, { color: tokens.textMuted }]}>PRESET</Text>
            <Text style={[styles.presetTitle, { color: tokens.text }]}>{p.label}</Text>
            <Text style={{ color: tokens.primary, marginTop: 16, fontWeight: '700' }}>Open →</Text>
          </Card>
        ))}
      </ScrollView>
      <FilterSheet
        visible={sheet}
        selected="30d"
        onSelect={(id) => router.push(`/reports/${id}`)}
        onClose={() => setSheet(false)}
      />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pad: { padding: 16, paddingBottom: 40 },
  row: { gap: 12, paddingRight: 16 },
  snap: { width: 220 },
  presetLabel: { fontSize: 10, fontWeight: '700', letterSpacing: 1.2 },
  presetTitle: { fontSize: 20, fontWeight: '800', marginTop: 8 },
})
