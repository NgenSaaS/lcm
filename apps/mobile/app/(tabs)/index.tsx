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
import { fetchDashboard } from '../../src/api/analytics'
import { BrandMark } from '../../src/components/BrandMark'
import { ErrorRetry } from '../../src/components/ErrorRetry'
import { KpiTile } from '../../src/components/KpiTile'
import { SectionHeader } from '../../src/components/SectionHeader'
import { SkeletonGrid } from '../../src/components/SkeletonCard'
import { useAuth } from '../../src/auth/AuthContext'
import { useTheme } from '../../src/theme/ThemeProvider'
import { formatCompact, formatMoney, formatNumber } from '../../src/utils/format'
import { LineChart } from 'react-native-gifted-charts'
import { ChartCard } from '../../src/components/ChartCard'

export default function HomeScreen() {
  const { tokens } = useTheme()
  const { workspace, user } = useAuth()
  const router = useRouter()
  const { width } = useWindowDimensions()
  const cols = width >= 768 ? 2 : 1

  const q = useQuery({
    queryKey: ['dashboard'],
    queryFn: fetchDashboard,
  })

  const counts = q.data?.counts || {}
  const trend = useMemo(() => {
    const rows = q.data?.revenueTrend || []
    return rows.map((r: { name: string; revenue: number }) => ({
      value: Number(r.revenue) || 0,
      label: r.name,
    }))
  }, [q.data])

  const openEnquiries = useMemo(() => {
    const by = q.data?.enquiryByStatus || {}
    return Object.entries(by)
      .filter(([k]) => !['Closed', 'Won', 'Lost'].includes(k))
      .reduce((s, [, n]) => s + Number(n || 0), 0)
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
        {user?.name ? `Welcome, ${user.name}` : 'Executive overview'}
      </Text>

      <SectionHeader title="Key numbers" subtitle="Live from your workspace dashboard" />

      {q.isLoading ? <SkeletonGrid /> : null}
      {q.isError ? (
        <ErrorRetry message="Could not load dashboard" onRetry={() => void q.refetch()} />
      ) : null}

      {!q.isLoading && !q.isError ? (
        <View style={[styles.grid, cols === 2 && styles.grid2]}>
          <View style={cols === 2 ? styles.half : undefined}>
            <KpiTile
              index={0}
              label="Open enquiries"
              value={formatNumber(openEnquiries)}
              hint={`${formatNumber(counts.enquiries)} total`}
              onPress={() => router.push('/(tabs)/reports')}
            />
          </View>
          <View style={cols === 2 ? styles.half : undefined}>
            <KpiTile
              index={1}
              label="Clients"
              value={formatNumber(counts.clients)}
            />
          </View>
          <View style={cols === 2 ? styles.half : undefined}>
            <KpiTile
              index={2}
              label="Quotations"
              value={formatNumber(counts.quotations)}
            />
          </View>
          <View style={cols === 2 ? styles.half : undefined}>
            <KpiTile
              index={3}
              label="Paid revenue"
              value={formatCompact(q.data?.revenuePaid)}
              hint={formatMoney(q.data?.revenuePaid)}
            />
          </View>
          <View style={cols === 2 ? styles.half : undefined}>
            <KpiTile
              index={4}
              label="Shipments"
              value={formatNumber(counts.shipments)}
            />
          </View>
          <View style={cols === 2 ? styles.half : undefined}>
            <KpiTile
              index={5}
              label="Invoices"
              value={formatNumber(counts.invoices)}
            />
          </View>
        </View>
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
