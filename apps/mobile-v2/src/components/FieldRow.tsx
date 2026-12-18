import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'

export function FieldRow({ label, value }: { label: string; value?: string | number | null }) {
  const { tokens } = useTheme()
  const shown = value == null || String(value).trim() === '' ? '—' : String(value)
  return (
    <View style={styles.row}>
      <Text style={[styles.label, { color: tokens.textMuted, fontFamily: tokens.fontMono }]}>
        {label.toUpperCase()}
      </Text>
      <Text style={[styles.value, { color: tokens.text, fontFamily: tokens.fontSans }]}>{shown}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { gap: 4, marginBottom: 14 },
  label: { fontSize: 10, fontWeight: '700', letterSpacing: 1.4 },
  value: { fontSize: 16, fontWeight: '600' },
})
