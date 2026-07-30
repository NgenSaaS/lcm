import React, { useMemo, useState } from 'react'
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { BarChart, LineChart, PieChart } from 'react-native-gifted-charts'
import { fetchReportsBundle } from '../../src/api/analytics'
import { ChartCard } from '../../src/components/ChartCard'
import { ErrorRetry } from '../../src/components/ErrorRetry'
import { FilterSheet, REPORT_PRESETS } from '../../src/components/FilterSheet'
import { KpiTile } from '../../src/components/KpiTile'
import { SectionHeader } from '../../src/components/SectionHeader'
import { SkeletonGrid } from '../../src/components/SkeletonCard'
import { useTheme } from '../../src/theme/ThemeProvider'
import { formatCompact, formatNumber } from '../../src/utils/format'
import { Pressable } from 'react-native'

export default function ReportDetailScreen() {
  const { preset: initial } = useLocalSearchParams<{ preset: string }>()
  const [preset, setPreset] = useState(initial || '30d')
  const [sheet, setSheet] = useState(false)
  const { tokens } = useTheme()
  const { width } = useWindowDimensions()

  const q = useQuery({
    queryKey: ['reports', preset],
    queryFn: () => fetchReportsBundle({ preset }),
  })

  const kpis = q.data?.kpis || {}
  const trend = useMemo(() => {
    const rows = q.data?.trend || q.data?.monthlyTrend || []
    return (rows as any[]).map((r) => ({
      value: Number(r.collected ?? r.revenue ?? r.billed ?? r.value ?? 0),
      label: String(r.name ?? r.label ?? r.month ?? ''),
    }))
  }, [q.data])

  const funnel = useMemo(() => {
    const raw = q.data?.funnel || q.data?.pipelineFunnel || []
    return (raw as any[]).map((r, i) => ({
      value: Number(r.count ?? r.value ?? 0),
      label: String(r.name ?? r.stage ?? r.label ?? `S${i + 1}`),
      frontColor: tokens.primary,
    }))
  }, [q.data, tokens.primary])

  const leaderboard = useMemo(() => {
    const raw = q.data?.salesLeaderboard || q.data?.leaderboard || []
    return (raw as any[]).slice(0, 6)
  }, [q.data])

  const aging = useMemo(() => {
    const raw = q.data?.aging || q.data?.arAging || []
    return (raw as any[]).map((r, i) => ({
      value: Number(r.amount ?? r.value ?? r.count ?? 0),
      color: [tokens.primary, tokens.warning, tokens.danger, tokens.textMuted][i % 4],
      text: String(r.bucket ?? r.name ?? r.label ?? ''),
    }))
  }, [q.data, tokens])

  const presetLabel = REPORT_PRESETS.find((p) => p.id === preset)?.label || preset

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.bg }}
      contentContainerStyle={styles.pad}
      refreshControl={
        <RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />
      }
    >
      <View style={styles.headerRow}>
        <SectionHeader title={presetLabel} subtitle="Executive report bundle" />
        <Pressable onPress={() => setSheet(true)} accessibilityRole="button">
          <Text style={{ color: tokens.primary, fontWeight: '700' }}>Filter</Text>
        </Pressable>
      </View>

      {q.isLoading ? <SkeletonGrid /> : null}
      {q.isError ? (
        <ErrorRetry message="Could not load reports" onRetry={() => void q.refetch()} />
      ) : null}

      {!q.isLoading && !q.isError ? (
        <>
          <View style={styles.grid}>
            <KpiTile index={0} label="Enquiries" value={formatNumber(kpis.enquiries)} />
            <KpiTile index={1} label="Quoted value" value={formatCompact(kpis.quotedValue)} />
            <KpiTile index={2} label="Collected" value={formatCompact(kpis.collected)} />
            <KpiTile index={3} label="Outstanding" value={formatCompact(kpis.outstanding)} />
            <KpiTile
              index={4}
              label="Conversion"
              value={`${formatNumber(kpis.conversionRate)}%`}
            />
            <KpiTile index={5} label="Pipeline" value={formatCompact(kpis.pipelineValue)} />
          </View>

          {trend.length > 0 ? (
            <ChartCard title="Trend" index={6}>
              <LineChart
                data={trend}
                thickness={2}
                color={tokens.primary}
                yAxisColor={tokens.border}
                xAxisColor={tokens.border}
                yAxisTextStyle={{ color: tokens.textMuted, fontSize: 10 }}
                xAxisLabelTextStyle={{ color: tokens.textMuted, fontSize: 10 }}
                width={Math.min(width - 64, 420)}
              />
            </ChartCard>
          ) : null}

          {funnel.length > 0 ? (
            <ChartCard title="Pipeline funnel" index={7}>
              <BarChart
                data={funnel}
                barWidth={28}
                spacing={18}
                roundedTop={false}
                roundedBottom={false}
                yAxisThickness={1}
                xAxisThickness={1}
                yAxisColor={tokens.border}
                xAxisColor={tokens.border}
                yAxisTextStyle={{ color: tokens.textMuted, fontSize: 10 }}
                xAxisLabelTextStyle={{ color: tokens.textMuted, fontSize: 9 }}
                width={Math.min(width - 64, 420)}
              />
            </ChartCard>
          ) : null}

          {leaderboard.length > 0 ? (
            <ChartCard title="Sales leaderboard" index={8}>
              {leaderboard.map((row: any, i: number) => (
                <View key={row.userId || row.name || i} style={styles.lbRow}>
                  <Text style={{ color: tokens.text, flex: 1 }}>
                    {row.name || row.userName || 'Rep'}
                  </Text>
                  <Text style={{ color: tokens.text, fontWeight: '700' }}>
                    {formatCompact(row.collected ?? row.revenue ?? row.quotedValue)}
                  </Text>
                </View>
              ))}
            </ChartCard>
          ) : null}

          {aging.length > 0 ? (
            <ChartCard title="AR aging" index={9}>
              <PieChart
                data={aging}
                donut
                radius={70}
                innerRadius={40}
                textColor={tokens.text}
                textSize={10}
              />
            </ChartCard>
          ) : null}
        </>
      ) : null}

      <FilterSheet
        visible={sheet}
        selected={preset}
        onSelect={setPreset}
        onClose={() => setSheet(false)}
      />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  pad: { padding: 16, paddingBottom: 48 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  grid: { gap: 12, marginBottom: 8 },
  lbRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e2e8f0',
  },
})
