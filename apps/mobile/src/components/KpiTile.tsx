import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Card } from './Card'
import { useTheme } from '../theme/ThemeProvider'

type Props = {
  label: string
  value: string
  hint?: string
  index?: number
  onPress?: () => void
}

export function KpiTile({ label, value, hint, index, onPress }: Props) {
  const { tokens } = useTheme()
  return (
    <Card index={index} onPress={onPress} style={styles.tile}>
      <Text
        style={[styles.label, { color: tokens.textMuted }]}
        accessibilityLabel={`${label}, ${value}`}
      >
        {label.toUpperCase()}
      </Text>
      <Text style={[styles.value, { color: tokens.text }]}>{value}</Text>
      {hint ? <Text style={[styles.hint, { color: tokens.textMuted }]}>{hint}</Text> : null}
    </Card>
  )
}

const styles = StyleSheet.create({
  tile: {
    minHeight: 108,
    justifyContent: 'flex-end',
  },
  label: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.2,
    marginBottom: 8,
  },
  value: {
    fontSize: 28,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  hint: {
    marginTop: 6,
    fontSize: 12,
  },
})
