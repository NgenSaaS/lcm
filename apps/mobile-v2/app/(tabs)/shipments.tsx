import React from 'react'
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { listPortalShipments } from '../../src/api/portal'
import { apiErrorMessage } from '../../src/api/errors'
import { asArray } from '../../src/utils/safe'
import { dash } from '../../src/utils/format'
import { useTheme } from '../../src/theme/ThemeProvider'
import { RecordCard } from '../../src/components/RecordCard'
import { EmptyState } from '../../src/components/EmptyState'
import { ErrorRetry } from '../../src/components/ErrorRetry'
import { SkeletonCard } from '../../src/components/SkeletonCard'
import { SectionHeader } from '../../src/components/SectionHeader'

export default function PortalShipments() {
  const { tokens } = useTheme()
  const router = useRouter()
  const q = useQuery({ queryKey: ['portal', 'shipments'], queryFn: listPortalShipments })
  const rows = asArray<Record<string, any>>(q.data)

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.bg }}
      contentContainerStyle={styles.pad}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
    >
      <SectionHeader title="Shipments" subtitle="Tracking and status" />
      {q.isLoading ? (
        <>
          <SkeletonCard height={140} />
          <SkeletonCard height={140} />
        </>
      ) : null}
      {q.isError ? (
        <ErrorRetry message={apiErrorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : null}
      {!q.isLoading && rows.length === 0 ? (
        <EmptyState title="No shipments" icon="ship" />
      ) : null}
      {rows.map((r, i) => {
        const tracking = String(r.trackingPublicId || r.id)
        return (
          <View key={tracking || String(i)} style={{ marginBottom: 12 }}>
            <RecordCard
              index={i}
              icon="ship"
              badge={dash(r.trackingPublicId)}
              title={dash(r.statusLabel || r.statusCode)}
              fields={[
                { label: 'Location', value: dash(r.locationLabel) },
                { label: 'Updated', value: dash(r.lastStatusAt) },
                { label: 'Invoice', value: dash(r.invoiceId) },
              ]}
              onPress={() => router.push(`/portal/shipment/${encodeURIComponent(tracking)}`)}
            />
          </View>
        )
      })}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  pad: { padding: 16, paddingBottom: 48 },
})
