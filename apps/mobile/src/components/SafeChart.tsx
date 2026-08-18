import React from 'react'
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'

type Props = {
  children: React.ReactNode
  fallback?: string
}

type State = { crashed: boolean }

/** Isolate gifted-charts native/JS throws so a bad series cannot kill the app. */
export class ChartErrorBoundary extends React.Component<Props, State> {
  state: State = { crashed: false }

  static getDerivedStateFromError() {
    return { crashed: true }
  }

  render() {
    if (this.state.crashed) {
      return (
        <View style={styles.fallback}>
          <Text style={styles.fallbackText}>
            {this.props.fallback || 'Chart unavailable'}
          </Text>
        </View>
      )
    }
    return this.props.children
  }
}

export function useChartSize() {
  const { width } = useWindowDimensions()
  const chartWidth = Math.max(200, width - 32 - 32 - 40)
  const chartHeight = 180
  return { width, chartWidth, chartHeight }
}

export function ChartLegend({
  items,
}: {
  items: { color: string; label: string }[]
}) {
  const { tokens } = useTheme()
  if (!items.length) return null
  return (
    <View style={styles.legend}>
      {items.map((item) => (
        <View key={item.label} style={styles.legendRow}>
          <View style={[styles.swatch, { backgroundColor: item.color }]} />
          <Text style={{ color: tokens.textMuted, fontSize: 12 }}>{item.label}</Text>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  fallback: { minHeight: 120, alignItems: 'center', justifyContent: 'center' },
  fallbackText: { color: '#556174', fontSize: 13 },
  legend: { marginTop: 12, gap: 6, alignItems: 'flex-start' },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  swatch: { width: 10, height: 10 },
})
