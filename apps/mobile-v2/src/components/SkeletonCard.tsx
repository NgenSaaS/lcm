import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'

export function SkeletonCard({ height = 100 }: { height?: number }) {
  const { tokens } = useTheme()
  return (
    <View
      style={[
        styles.box,
        {
          height,
          backgroundColor: tokens.border,
          borderRadius: tokens.radius,
        },
      ]}
    />
  )
}

export function SkeletonGrid() {
  return (
    <View style={styles.grid}>
      <View style={styles.half}>
        <SkeletonCard height={108} />
      </View>
      <View style={styles.half}>
        <SkeletonCard height={108} />
      </View>
      <View style={styles.half}>
        <SkeletonCard height={108} />
      </View>
      <View style={styles.half}>
        <SkeletonCard height={108} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  box: { marginBottom: 0 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  half: { width: '48%', marginBottom: 12 },
})
