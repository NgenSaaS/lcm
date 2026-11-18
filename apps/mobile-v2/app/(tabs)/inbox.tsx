import React, { useMemo } from 'react'
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useAuth } from '../../src/auth/AuthContext'
import { listEnquiries } from '../../src/api/crm'
import { apiErrorMessage } from '../../src/api/errors'
import {
  clientLabel,
  enquiryDisplayId,
  getPricesForLine,
  laneLabel,
  pricingUserHasAnyLineAccess,
  serviceLabel,
  visiblePricingLines,
} from '../../src/domain/enquiry'
import { asArray } from '../../src/utils/safe'
import { useTheme } from '../../src/theme/ThemeProvider'
import { RecordCard } from '../../src/components/RecordCard'
import { EmptyState } from '../../src/components/EmptyState'
import { ErrorRetry } from '../../src/components/ErrorRetry'
import { SkeletonCard } from '../../src/components/SkeletonCard'
import { SectionHeader } from '../../src/components/SectionHeader'
import { BrandHomeCanvas } from '../../src/components/BrandHomeCanvas'

export default function PricingInbox() {
  const { tokens } = useTheme()
  const { user } = useAuth()
  const router = useRouter()
  const q = useQuery({ queryKey: ['enquiries'], queryFn: () => listEnquiries() })
  const userId = String(user?.id || '')

  const rows = useMemo(() => {
    return asArray<Record<string, any>>(q.data).filter((e) => {
      if (String(e.status) === 'Closed') return false
      return pricingUserHasAnyLineAccess(e, userId)
    })
  }, [q.data, userId])

  return (
    <BrandHomeCanvas compact>
      <ScrollView
        style={{ flex: 1, backgroundColor: tokens.bg }}
        contentContainerStyle={styles.pad}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      >
        <SectionHeader title="Pricing inbox" subtitle="Assigned enquiries that need prices" />
        {q.isLoading ? (
          <>
            <SkeletonCard height={160} />
            <SkeletonCard height={160} />
          </>
        ) : null}
        {q.isError ? (
          <ErrorRetry message={apiErrorMessage(q.error)} onRetry={() => void q.refetch()} />
        ) : null}
        {!q.isLoading && rows.length === 0 ? (
          <EmptyState
            title="Inbox empty"
            message="No assigned enquiries need prices right now."
            icon="inbox"
          />
        ) : null}
        {rows.map((e, i) => {
          const lines = visiblePricingLines(e, userId)
          const priced = lines.filter((li) => getPricesForLine(e, userId, String(li.id)).length > 0).length
          return (
            <View key={String(e.id || i)} style={{ marginBottom: 12 }}>
              <RecordCard
                index={i}
                icon="tag"
                badge={enquiryDisplayId(e)}
                title={clientLabel(e)}
                fields={[
                  { label: 'Lane', value: laneLabel(e) },
                  { label: 'Service', value: serviceLabel(e) },
                  { label: 'Status', value: String(e.status || 'New') },
                  { label: 'Price options', value: `${priced}/${lines.length} lines` },
                ]}
                onPress={() => router.push(`/enquiry/price/${encodeURIComponent(String(e.id))}`)}
              />
            </View>
          )
        })}
      </ScrollView>
    </BrandHomeCanvas>
  )
}

const styles = StyleSheet.create({
  pad: { padding: 16, paddingBottom: 48 },
})
