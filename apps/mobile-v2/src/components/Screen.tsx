import React from 'react'
import { RefreshControl, ScrollView, StyleSheet, View, ViewStyle } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'

export function Screen({
  children,
  style,
  padded = true,
  onRefresh,
  refreshing,
}: {
  children: React.ReactNode
  style?: ViewStyle
  padded?: boolean
  onRefresh?: () => void
  refreshing?: boolean
}) {
  const { tokens } = useTheme()
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.bg }}
      contentContainerStyle={[padded && styles.pad, style]}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? (
          <RefreshControl refreshing={Boolean(refreshing)} onRefresh={onRefresh} />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  )
}

export function KpiGrid({ children }: { children: React.ReactNode }) {
  return <View style={styles.grid}>{children}</View>
}

export function KpiCell({ children }: { children: React.ReactNode }) {
  return <View style={styles.half}>{children}</View>
}

const styles = StyleSheet.create({
  pad: { padding: 16, paddingBottom: 48, gap: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  half: { width: '48%', marginBottom: 12 },
})
