import React, { useMemo } from 'react'
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { fetchExecutiveAnalytics } from '../../src/api/executive'
import { BrandMark } from '../../src/components/BrandMark'
import { ErrorRetry } from '../../src/components/ErrorRetry'
import { KpiTile } from '../../src/components/KpiTile'
import { RecordCard } from '../../src/components/RecordCard'
import { SectionHeader } from '../../src/components/SectionHeader'
import { SkeletonGrid } from '../../src/components/SkeletonCard'
import { ChartCard } from '../../src/components/ChartCard'
import { ChartErrorBoundary, useChartSize } from '../../src/components/SafeChart'
import { useAuth } from '../../src/auth/AuthContext'
import { useTheme } from '../../src/theme/ThemeProvider'
import { formatCompact, formatMoney, formatNumber } from '../../src/utils/format'
import { sanitizeLineData } from '../../src/utils/safe'
import { LineChart } from 'react-native-gifted-charts'
import { AppIcon } from '../../src/components/AppIcon'

/**
 * Boss Console — strict read-only executive insights (REQ 3.5).
 * CREATE / UPDATE / DELETE disabled by design.
 */
export default function BossConsoleScreen() {
  const { tokens } = useTheme()
  const { workspace, user } = useAuth()
  const router = useRouter()
  const { chartWidth, chartHeight } = useChartSize()

  const q = useQuery({
    queryKey: ['executive-analytics'],
    queryFn: fetchExecutiveAnalytics,
  })

  const trend = useMemo(
    () => sanitizeLineData(q.data?.revenueTrend),
    [q.data],
  )

  const counts = q.data?.counts || {}

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.bg }}
      contentContainerStyle={styles.pad}
      refreshControl={
        <RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />
      }
    >
      <BrandMark
        name={workspace?.applicationName || workspace?.name}
        logoUrl={workspace?.applicationLogoUrl}
      />
      <Text style={[styles.greet, { color: tokens.textMuted }]}>
        {user?.name ? `Welcome, ${user.name}` : 'Executive overview'} · Read-only
      </Text>

      <SectionHeader
        title="Network performance"
        subtitle="Revenue, TEU throughput, and branch rankings"
      />

      {q.isLoading ? <SkeletonGrid /> : null}
      {q.isError ? (
        <ErrorRetry message="Could not load analytics" onRetry={() => void q.refetch()} />
      ) : null}

      {!q.isLoading && !q.isError ? (
        <View style={styles.grid}>
          <View style={styles.half}>
            <KpiTile
              index={0}
              label="Network revenue"
              value={formatCompact(q.data?.totalNetworkRevenue)}
              hint={formatMoney(q.data?.totalNetworkRevenue)}
              onPress={() => router.push('/(tabs)/reports')}
            />
          </View>
          <View style={styles.half}>
            <KpiTile
              index={1}
              label="Volume (TEUs)"
              value={formatNumber(q.data?.volumeTeu)}
            />
          </View>
          <View style={styles.half}>
            <KpiTile
              index={2}
              label="Tonnage"
              value={formatNumber(q.data?.volumeTonnage)}
            />
          </View>
          <View style={styles.half}>
            <KpiTile
              index={3}
              label="Shipments"
              value={formatNumber(q.data?.counts?.shipments ?? counts.shipments)}
            />
          </View>
          <View style={styles.half}>
            <KpiTile index={4} label="Clients" value={formatNumber(counts.clients)} />
          </View>
          <View style={styles.half}>
            <KpiTile index={5} label="Enquiries" value={formatNumber(counts.enquiries)} />
          </View>
          <View style={styles.half}>
            <KpiTile index={6} label="Quotations" value={formatNumber(counts.quotations)} />
          </View>
          <View style={styles.half}>
            <KpiTile index={7} label="Invoices" value={formatNumber(counts.invoices)} />
          </View>
        </View>
      ) : null}

      {(q.data?.branchRankings || []).length > 0 ? (
        <>
          <SectionHeader title="Branch ranking" subtitle="Multi-branch revenue matrix" />
          {(q.data?.branchRankings || []).map((b, i) => (
            <View key={`${b.name}-${b.rank}`} style={{ marginBottom: 10 }}>
              <RecordCard
                index={i}
                icon="building"
                badge={`#${b.rank}`}
                title={b.name}
                fields={[{ label: 'REVENUE', value: formatMoney(b.revenue) }]}
                readOnly
              />
            </View>
          ))}
        </>
      ) : null}

      {trend.length > 0 ? (
        <>
          <SectionHeader title="Revenue trend" subtitle="Paid invoices by month" />
          <ChartCard title="Collected" index={6}>
            <ChartErrorBoundary>
              <LineChart
                data={trend}
                thickness={2}
                color={tokens.primary}
                hideDataPoints={trend.length > 8}
                yAxisColor={tokens.border}
                xAxisColor={tokens.border}
                yAxisTextStyle={{ color: tokens.textMuted, fontSize: 10 }}
                xAxisLabelTextStyle={{ color: tokens.textMuted, fontSize: 10 }}
                backgroundColor={tokens.surface}
                width={chartWidth}
                height={chartHeight}
                noOfSections={4}
                isAnimated={false}
              />
            </ChartErrorBoundary>
          </ChartCard>
        </>
      ) : null}

      <Pressable
        onPress={() => router.push('/(tabs)/reports')}
        style={[styles.reportsLink, { borderColor: tokens.primary }]}
        accessibilityRole="button"
      >
        <AppIcon name="bar-chart" size={16} color={tokens.primary} />
        <Text style={{ color: tokens.primary, fontWeight: '700' }}>Open reports</Text>
      </Pressable>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  pad: { padding: 16, paddingBottom: 40 },
  greet: { marginTop: 8, marginBottom: 8, fontSize: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  half: { width: '48%', marginBottom: 12 },
  reportsLink: {
    marginTop: 16,
    minHeight: 48,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
})
