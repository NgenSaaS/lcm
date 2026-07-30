import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'

export function EmptyState({
  title,
  message,
}: {
  title: string
  message?: string
}) {
  const { tokens } = useTheme()
  return (
    <View style={styles.wrap}>
      <Text style={[styles.title, { color: tokens.text }]}>{title}</Text>
      {message ? (
        <Text style={[styles.msg, { color: tokens.textMuted }]}>{message}</Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { paddingVertical: 32, alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '700' },
  msg: { marginTop: 8, fontSize: 13, textAlign: 'center', paddingHorizontal: 24 },
})
