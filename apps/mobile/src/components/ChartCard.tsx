import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Card } from './Card'
import { useTheme } from '../theme/ThemeProvider'

export function ChartCard({
  title,
  children,
  index,
}: {
  title: string
  children: React.ReactNode
  index?: number
}) {
  const { tokens } = useTheme()
  return (
    <Card index={index} style={styles.wrap}>
      <Text style={[styles.title, { color: tokens.text }]}>{title}</Text>
      <View style={styles.body}>{children}</View>
    </Card>
  )
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 12, paddingBottom: 8 },
  title: { fontSize: 14, fontWeight: '700', marginBottom: 12 },
  body: { minHeight: 160, overflow: 'hidden' },
})
