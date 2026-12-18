import React from 'react'
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { listPortalInvoices } from '../../src/api/portal'
import { apiErrorMessage } from '../../src/api/errors'
import { asArray } from '../../src/utils/safe'
import { dash, formatMoney } from '../../src/utils/format'
import { useTheme } from '../../src/theme/ThemeProvider'
import { RecordCard } from '../../src/components/RecordCard'
import { EmptyState } from '../../src/components/EmptyState'
import { ErrorRetry } from '../../src/components/ErrorRetry'
import { SkeletonCard } from '../../src/components/SkeletonCard'
import { SectionHeader } from '../../src/components/SectionHeader'

export default function PortalInvoices() {
  const { tokens } = useTheme()
  const router = useRouter()
  const q = useQuery({ queryKey: ['portal', 'invoices'], queryFn: listPortalInvoices })
  const rows = asArray<Record<string, any>>(q.data)

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.bg }}
      contentContainerStyle={styles.pad}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
    >
      <SectionHeader title="Invoices" subtitle="Payment status and totals" />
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
        <EmptyState title="No invoices" icon="file-text" />
      ) : null}
      {rows.map((r, i) => (
        <View key={String(r.id || i)} style={{ marginBottom: 12 }}>
          <RecordCard
            index={i}
            icon="file-text"
            badge={dash(r.invoiceId)}
            title={dash(r.paymentStatus)}
            fields={[
              { label: 'Total', value: formatMoney(r.totalAmount, r.currency || 'USD') },
              { label: 'Due', value: dash(r.dueDate) },
              { label: 'Enquiry ID', value: dash(r.enquiryId) },
            ]}
            onPress={() => router.push(`/portal/invoice/${encodeURIComponent(String(r.id))}`)}
          />
        </View>
      ))}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  pad: { padding: 16, paddingBottom: 48 },
})
