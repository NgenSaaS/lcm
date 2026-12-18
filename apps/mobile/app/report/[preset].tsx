import React, { useMemo, useState } from 'react'
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { BarChart, LineChart, PieChart } from 'react-native-gifted-charts'
import { fetchReportsBundle } from '../../src/api/analytics'
import { ChartCard } from '../../src/components/ChartCard'
import { ChartErrorBoundary, ChartLegend, useChartSize } from '../../src/components/SafeChart'
import { ErrorRetry } from '../../src/components/ErrorRetry'
import { FilterSheet, REPORT_PRESETS } from '../../src/components/FilterSheet'
import { KpiTile } from '../../src/components/KpiTile'
import { SectionHeader } from '../../src/components/SectionHeader'
import { SkeletonGrid } from '../../src/components/SkeletonCard'
import { AppIcon } from '../../src/components/AppIcon'
import { useTheme } from '../../src/theme/ThemeProvider'
import { formatCompact, formatNumber } from '../../src/utils/format'
import {
  funnelToBars,
  normalizeReportsKpis,
  sanitizeLineData,
  sanitizePieData,
  statusToBars,
  asArray,
} from '../../src/utils/safe'

export default function ReportDetailScreen() {
  const { preset: initial } = useLocalSearchParams<{ preset: string }>()
  const [preset, setPreset] = useState(initial || 'ytd')
  const [sheet, setSheet] = useState(false)
  const { tokens } = useTheme()
  const { chartWidth, chartHeight } = useChartSize()

  const q = useQuery({
    queryKey: ['reports', preset],
    queryFn: () => fetchReportsBundle({ preset }),
  })

  const kpis = normalizeReportsKpis(q.data?.kpis)
  const piePalette = [tokens.primary, tokens.warning, tokens.danger, tokens.accent, tokens.textMuted]

  const trend = useMemo(
    () => sanitizeLineData(q.data?.trend || q.data?.monthlyTrend),
    [q.data],
  )

  const funnel = useMemo(() => {
    const fromFunnel = funnelToBars(q.data?.funnel || q.data?.pipelineFunnel, tokens.primary)
    if (fromFunnel.some((r) => r.value > 0)) return fromFunnel
    return statusToBars(q.data?.byStatus, tokens.primary)
  }, [q.data, tokens.primary])

  const leaderboard = useMemo(
    () => asArray(q.data?.salesLeaderboard || q.data?.leaderboard).slice(0, 6),
    [q.data],
  )

  const aging = useMemo(() => {
    const pie = sanitizePieData(q.data?.aging || q.data?.arAging, piePalette)
    if (pie.length) return pie
    return sanitizePieData(q.data?.invPay || q.data?.quoteStatus, piePalette)
  }, [q.data, piePalette.join(',')])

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
        <SectionHeader
          title={presetLabel}
          subtitle="Executive report bundle"
          style={styles.headerCopy}
        />
        <Pressable
          onPress={() => setSheet(true)}
          accessibilityRole="button"
          accessibilityLabel="Filter date range"
          style={[styles.filterBtn, { borderColor: tokens.border }]}
        >
          <AppIcon name="filter" size={16} color={tokens.primary} />
        </Pressable>
      </View>

      {q.isLoading ? <SkeletonGrid /> : null}
      {q.isError ? (
        <ErrorRetry message="Could not load reports" onRetry={() => void q.refetch()} />
      ) : null}

      {!q.isLoading && !q.isError ? (
        <>
          <View style={styles.grid}>
            <View style={styles.half}>
              <KpiTile index={0} label="New clients" value={formatNumber(kpis.newClients)} />
            </View>
            <View style={styles.half}>
              <KpiTile index={1} label="Enquiries" value={formatNumber(kpis.enquiries)} />
            </View>
            <View style={styles.half}>
              <KpiTile index={2} label="Quotations" value={formatNumber(kpis.quotations)} />
            </View>
            <View style={styles.half}>
              <KpiTile index={3} label="Invoices" value={formatNumber(kpis.invoices)} />
            </View>
            <View style={styles.half}>
              <KpiTile index={4} label="Quoted value" value={formatCompact(kpis.quotedValue)} />
            </View>
            <View style={styles.half}>
              <KpiTile index={5} label="Collected" value={formatCompact(kpis.collected)} />
            </View>
            <View style={styles.half}>
              <KpiTile
                index={6}
                label="Conversion"
                value={`${formatNumber(kpis.conversionRate)}%`}
              />
            </View>
            <View style={styles.half}>
              <KpiTile index={7} label="Pipeline" value={formatCompact(kpis.pipelineValue)} />
            </View>
          </View>

          {trend.length > 0 ? (
            <ChartCard title="Trend" index={8}>
              <ChartErrorBoundary>
                <LineChart
                  data={trend}
                  thickness={2}
                  color={tokens.primary}
                  yAxisColor={tokens.border}
                  xAxisColor={tokens.border}
                  yAxisTextStyle={{ color: tokens.textMuted, fontSize: 10 }}
                  xAxisLabelTextStyle={{ color: tokens.textMuted, fontSize: 10 }}
                  width={chartWidth}
                  height={chartHeight}
                  hideDataPoints={trend.length > 8}
                  noOfSections={4}
                  isAnimated={false}
                />
              </ChartErrorBoundary>
            </ChartCard>
          ) : null}

          {funnel.length > 0 ? (
            <ChartCard title="Pipeline funnel" index={9}>
              <ChartErrorBoundary>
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
                  width={chartWidth}
                  height={chartHeight}
                  noOfSections={4}
                  isAnimated={false}
                />
              </ChartErrorBoundary>
            </ChartCard>
          ) : null}

          {leaderboard.length > 0 ? (
            <ChartCard title="Sales leaderboard" index={10}>
              {leaderboard.map((row: any, i: number) => (
                <View
                  key={row.userId || row.name || i}
                  style={[styles.lbRow, { borderBottomColor: tokens.border }]}
                >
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
            <ChartCard title="AR aging" index={11}>
              <ChartErrorBoundary>
                <View style={styles.pieWrap}>
                  <PieChart
                    data={aging}
                    donut
                    radius={70}
                    innerRadius={40}
                    textColor={tokens.text}
                    textSize={10}
                    isAnimated={false}
                  />
                  <ChartLegend items={aging.map((s) => ({ color: s.color, label: s.text }))} />
                </View>
              </ChartErrorBoundary>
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
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerCopy: { flex: 1, marginTop: 0 },
  filterBtn: {
    width: 44,
    height: 44,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  half: { width: '48%', marginBottom: 12 },
  lbRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pieWrap: { alignItems: 'center' },
})
