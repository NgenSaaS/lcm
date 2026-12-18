import React from 'react'
import { Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'

export function SectionHeader({
  title,
  subtitle,
  style,
}: {
  title: string
  subtitle?: string
  style?: ViewStyle
}) {
  const { tokens } = useTheme()
  return (
    <View style={[styles.wrap, style]}>
      <Text style={[styles.title, { color: tokens.text }]}>{title}</Text>
      {subtitle ? (
        <Text style={[styles.sub, { color: tokens.textMuted }]}>{subtitle}</Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 12, marginTop: 8, flexShrink: 1 },
  title: { fontSize: 18, fontWeight: '700' },
  sub: { marginTop: 4, fontSize: 13 },
})
