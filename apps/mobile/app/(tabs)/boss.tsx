import React, { useMemo } from 'react'
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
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
import { useAuth } from '../../src/auth/AuthContext'
import { useTheme } from '../../src/theme/ThemeProvider'
import { formatCompact, formatMoney, formatNumber } from '../../src/utils/format'
import { LineChart } from 'react-native-gifted-charts'

/**
 * Boss Console — strict read-only executive insights (REQ 3.5).
 * CREATE / UPDATE / DELETE disabled by design.
 */
export default function BossConsoleScreen() {
  const { tokens } = useTheme()
  const { workspace, user } = useAuth()
  const router = useRouter()
  const { width } = useWindowDimensions()
  const cols = width >= 768 ? 2 : 1

  const q = useQuery({
    queryKey: ['executive-analytics'],
    queryFn: fetchExecutiveAnalytics,
  })

  const trend = useMemo(() => {
    const rows = q.data?.revenueTrend || []
    return rows.map((r: { name: string; revenue: number }) => ({
      value: Number(r.revenue) || 0,
      label: r.name,
    }))
  }, [q.data])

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
        <View style={[styles.grid, cols === 2 && styles.grid2]}>
          <View style={cols === 2 ? styles.half : undefined}>
            <KpiTile
              index={0}
              label="Network revenue"
              value={formatCompact(q.data?.totalNetworkRevenue)}
              hint={formatMoney(q.data?.totalNetworkRevenue)}
              onPress={() => router.push('/(tabs)/reports')}
            />
          </View>
          <View style={cols === 2 ? styles.half : undefined}>
            <KpiTile
              index={1}
              label="Volume (TEUs)"
              value={formatNumber(q.data?.volumeTeu)}
            />
          </View>
          <View style={cols === 2 ? styles.half : undefined}>
            <KpiTile
              index={2}
              label="Tonnage"
              value={formatNumber(q.data?.volumeTonnage)}
            />
          </View>
          <View style={cols === 2 ? styles.half : undefined}>
            <KpiTile
              index={3}
              label="Shipments"
              value={formatNumber(q.data?.counts?.shipments)}
            />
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
                icon={`#${b.rank}`}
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
              width={Math.min(width - 64, 420)}
            />
          </ChartCard>
        </>
      ) : null}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  pad: { padding: 16, paddingBottom: 40 },
  greet: { marginTop: 8, marginBottom: 8, fontSize: 14 },
  grid: { gap: 12 },
  grid2: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  half: { width: '48%' },
})
