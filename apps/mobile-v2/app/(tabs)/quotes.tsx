import React from 'react'
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { listPortalQuotations } from '../../src/api/portal'
import { apiErrorMessage } from '../../src/api/errors'
import { asArray } from '../../src/utils/safe'
import { dash, formatMoney } from '../../src/utils/format'
import { useTheme } from '../../src/theme/ThemeProvider'
import { RecordCard } from '../../src/components/RecordCard'
import { EmptyState } from '../../src/components/EmptyState'
import { ErrorRetry } from '../../src/components/ErrorRetry'
import { SkeletonCard } from '../../src/components/SkeletonCard'
import { SectionHeader } from '../../src/components/SectionHeader'
import { BrandHomeCanvas } from '../../src/components/BrandHomeCanvas'

export default function PortalQuotes() {
  const { tokens } = useTheme()
  const router = useRouter()
  const q = useQuery({ queryKey: ['portal', 'quotations'], queryFn: listPortalQuotations })
  const rows = asArray<Record<string, any>>(q.data)

  return (
    <BrandHomeCanvas compact>
      <ScrollView
        style={{ flex: 1, backgroundColor: tokens.bg }}
        contentContainerStyle={styles.pad}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      >
      <SectionHeader title="Quotes" subtitle="Portal quotations" />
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
        <EmptyState title="No quotes" message="Quotations from your account will appear here." icon="file-text-o" />
      ) : null}
      {rows.map((r, i) => (
        <View key={String(r.id || i)} style={{ marginBottom: 12 }}>
          <RecordCard
            index={i}
            icon="file-text-o"
            badge={dash(r.quoteId)}
            title={dash(r.status)}
            fields={[
              { label: 'Enquiry ID', value: dash(r.enquiryId) },
              { label: 'Amount', value: formatMoney(r.finalAmount, r.currency || 'USD') },
              { label: 'Valid until', value: dash(r.validUntil) },
            ]}
            onPress={() => router.push(`/portal/quote/${encodeURIComponent(String(r.id))}`)}
          />
        </View>
      ))}
      </ScrollView>
    </BrandHomeCanvas>
  )
}

const styles = StyleSheet.create({
  pad: { padding: 16, paddingBottom: 48 },
})
