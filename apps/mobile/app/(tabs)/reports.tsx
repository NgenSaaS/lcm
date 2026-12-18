import React, { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Card } from '../../src/components/Card'
import { SectionHeader } from '../../src/components/SectionHeader'
import { REPORT_PRESETS, FilterSheet } from '../../src/components/FilterSheet'
import { useTheme } from '../../src/theme/ThemeProvider'
import { useAuth } from '../../src/auth/AuthContext'
import { EmptyState } from '../../src/components/EmptyState'
import { AppIcon } from '../../src/components/AppIcon'

export default function ReportsHubScreen() {
  const { tokens } = useTheme()
  const { user } = useAuth()
  const router = useRouter()
  const [sheet, setSheet] = useState(false)
  const [selected, setSelected] = useState('ytd')
  const modules = user?.enabledModules || []
  const reportsOn = modules.length === 0 || modules.includes('reports')

  if (!reportsOn) {
    return (
      <View style={[styles.flex, { backgroundColor: tokens.bg }]}>
        <EmptyState
          title="Reports module off"
          message="Ask an admin to enable the Reports module for this workspace."
          icon="ban"
        />
      </View>
    )
  }

  const openPreset = (id: string) => {
    setSelected(id)
    router.push(`/report/${id}`)
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.bg }}
      contentContainerStyle={styles.pad}
    >
      <View style={styles.headerRow}>
        <SectionHeader
          title="Reports"
          subtitle="Same analytics as the desktop CRM"
          style={styles.headerCopy}
        />
        <Pressable
          onPress={() => setSheet(true)}
          style={[styles.filterBtn, { borderColor: tokens.border }]}
          accessibilityRole="button"
          accessibilityLabel="Change date range"
        >
          <AppIcon name="calendar" size={16} color={tokens.primary} />
        </Pressable>
      </View>
      <View style={styles.chips}>
        {REPORT_PRESETS.map((p, i) => (
          <Card
            key={p.id}
            index={i}
            onPress={() => openPreset(p.id)}
            style={styles.chip}
          >
            <Text style={[styles.presetLabel, { color: tokens.primary }]}>PRESET</Text>
            <Text style={[styles.presetTitle, { color: tokens.text }]}>{p.label}</Text>
            <View style={styles.openRow}>
              <Text style={{ color: tokens.primary, fontWeight: '700' }}>Open</Text>
              <AppIcon name="chevron-right" size={12} color={tokens.primary} />
            </View>
          </Card>
        ))}
      </View>
      <FilterSheet
        visible={sheet}
        selected={selected}
        onSelect={(id) => openPreset(id)}
        onClose={() => setSheet(false)}
      />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pad: { padding: 16, paddingBottom: 40 },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  headerCopy: { flex: 1, marginTop: 0 },
  filterBtn: {
    width: 44,
    height: 44,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  chip: { width: '48%', marginBottom: 12, minHeight: 120 },
  presetLabel: { fontSize: 10, fontWeight: '700', letterSpacing: 1.2 },
  presetTitle: { fontSize: 16, fontWeight: '800', marginTop: 8 },
  openRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 16 },
})
