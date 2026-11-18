import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useAuth } from '../../src/auth/AuthContext'
import { listEnquiries } from '../../src/api/crm'
import { listInvoices, listQuotations } from '../../src/api/documents'
import { apiErrorMessage } from '../../src/api/errors'
import {
  STATUS_OPTIONS,
  clientLabel,
  enquiryDisplayId,
  laneLabel,
  serviceLabel,
  statusCounts,
  targetBudgetValue,
} from '../../src/domain/enquiry'
import { asArray } from '../../src/utils/safe'
import { formatMoney } from '../../src/utils/format'
import { useTheme } from '../../src/theme/ThemeProvider'
import { Screen, KpiGrid, KpiCell } from '../../src/components/Screen'
import { BrandHomeCanvas } from '../../src/components/BrandHomeCanvas'
import { KpiTile } from '../../src/components/KpiTile'
import { RecordCard } from '../../src/components/RecordCard'
import { SectionHeader } from '../../src/components/SectionHeader'
import { ErrorRetry } from '../../src/components/ErrorRetry'
import { SkeletonGrid, SkeletonCard } from '../../src/components/SkeletonCard'
import { EmptyState } from '../../src/components/EmptyState'

export default function SalesHome() {
  const { tokens } = useTheme()
  const { user } = useAuth()
  const router = useRouter()
  const enq = useQuery({ queryKey: ['enquiries'], queryFn: () => listEnquiries() })
  const quotes = useQuery({ queryKey: ['quotations'], queryFn: () => listQuotations() })
  const invoices = useQuery({ queryKey: ['invoices'], queryFn: () => listInvoices() })
  const rows = asArray<Record<string, any>>(enq.data)
  const counts = statusCounts(rows)
  const recent = rows.slice(0, 6)
  const loading = enq.isLoading || quotes.isLoading || invoices.isLoading
  const err = enq.error || quotes.error || invoices.error

  return (
    <BrandHomeCanvas compact>
      <Screen
        padded={false}
        onRefresh={() => {
          void enq.refetch()
          void quotes.refetch()
          void invoices.refetch()
        }}
        refreshing={enq.isRefetching || quotes.isRefetching || invoices.isRefetching}
      >
        <View style={styles.inner}>
          <Text style={[styles.hello, { color: tokens.textMuted, fontFamily: tokens.fontMono }]}>
            SALES
          </Text>
          <Text style={[styles.hero, { color: tokens.text, fontFamily: tokens.fontSansBold }]}>
            {user?.name || 'Home'}
          </Text>

          {loading ? <SkeletonGrid /> : null}
          {err ? (
            <ErrorRetry
              message={apiErrorMessage(err)}
              onRetry={() => {
                void enq.refetch()
                void quotes.refetch()
                void invoices.refetch()
              }}
            />
          ) : null}

          {!loading && !err ? (
            <KpiGrid>
              {STATUS_OPTIONS.map((s, i) => (
                <KpiCell key={s}>
                  <KpiTile
                    index={i}
                    label={s}
                    value={String(counts[s] || 0)}
                    onPress={() => router.push('/(tabs)/enquiries')}
                  />
                </KpiCell>
              ))}
              <KpiCell>
                <KpiTile
                  label="Quotes"
                  value={String(asArray(quotes.data).length)}
                  onPress={() => router.push('/(tabs)/documents')}
                />
              </KpiCell>
              <KpiCell>
                <KpiTile
                  label="Invoices"
                  value={String(asArray(invoices.data).length)}
                  onPress={() => router.push('/(tabs)/documents')}
                />
              </KpiCell>
            </KpiGrid>
          ) : null}

          <SectionHeader title="Recent enquiries" subtitle="Live pipeline" />
          {enq.isLoading ? <SkeletonCard height={140} /> : null}
          {!enq.isLoading && recent.length === 0 ? (
            <EmptyState title="No enquiries yet" message="Create an enquiry from the Enquiries tab." />
          ) : null}
          {recent.map((e, i) => (
            <RecordCard
              key={String(e.id || i)}
              index={i}
              icon="briefcase"
              badge={enquiryDisplayId(e)}
              title={clientLabel(e)}
              fields={[
                { label: 'Lane', value: laneLabel(e) },
                { label: 'Service', value: serviceLabel(e) },
                { label: 'Target budget', value: formatMoney(targetBudgetValue(e)) },
                { label: 'Status', value: String(e.status || 'New') },
              ]}
              onPress={() => router.push(`/enquiry/${encodeURIComponent(String(e.id))}`)}
            />
          ))}
          {recent.length > 0 ? (
            <Pressable
              onPress={() => router.push('/(tabs)/enquiries')}
              style={{ minHeight: 44, justifyContent: 'center' }}
            >
              <Text style={{ color: tokens.primary, fontWeight: '700' }}>View all enquiries</Text>
            </Pressable>
          ) : null}
        </View>
      </Screen>
    </BrandHomeCanvas>
  )
}

const styles = StyleSheet.create({
  inner: { padding: 16, paddingBottom: 48, gap: 12 },
  hello: { fontSize: 10, fontWeight: '700', letterSpacing: 1.8 },
  hero: { fontSize: 28, fontWeight: '800', letterSpacing: -0.5, marginBottom: 8 },
})
