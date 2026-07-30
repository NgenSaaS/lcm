import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'

export function SectionHeader({
  title,
  subtitle,
}: {
  title: string
  subtitle?: string
}) {
  const { tokens } = useTheme()
  return (
    <View style={styles.wrap}>
      <Text style={[styles.title, { color: tokens.text }]}>{title}</Text>
      {subtitle ? (
        <Text style={[styles.sub, { color: tokens.textMuted }]}>{subtitle}</Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 12, marginTop: 8 },
  title: { fontSize: 18, fontWeight: '700' },
  sub: { marginTop: 4, fontSize: 13 },
})
