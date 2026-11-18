import React, { useMemo, useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { listClients } from '../../src/api/crm'
import { listInvoices, listQuotations } from '../../src/api/documents'
import { apiErrorMessage } from '../../src/api/errors'
import { clientLabel } from '../../src/domain/enquiry'
import { quotationDisplayId } from '../../src/domain/quotation'
import { invoiceDisplayId } from '../../src/domain/invoice'
import { asArray } from '../../src/utils/safe'
import { dash, formatMoney } from '../../src/utils/format'
import { useTheme } from '../../src/theme/ThemeProvider'
import { ChipRow } from '../../src/components/ChipRow'
import { RecordCard } from '../../src/components/RecordCard'
import { EmptyState } from '../../src/components/EmptyState'
import { ErrorRetry } from '../../src/components/ErrorRetry'
import { SkeletonCard } from '../../src/components/SkeletonCard'
import { Fab } from '../../src/components/FormControls'

const KINDS = ['Quotes', 'Invoices'] as const

export default function DocumentsScreen() {
  const { tokens } = useTheme()
  const router = useRouter()
  const [kind, setKind] = useState<string | null>('Quotes')
  const quotes = useQuery({ queryKey: ['quotations'], queryFn: () => listQuotations() })
  const invoices = useQuery({ queryKey: ['invoices'], queryFn: () => listInvoices() })
  const clients = useQuery({ queryKey: ['clients'], queryFn: () => listClients() })

  const clientMap = useMemo(() => {
    const m: Record<string, Record<string, any>> = {}
    for (const c of asArray<Record<string, any>>(clients.data)) m[String(c.id)] = c
    return m
  }, [clients.data])

  const isQuotes = kind !== 'Invoices'
  const q = isQuotes ? quotes : invoices
  const rows = asArray<Record<string, any>>(q.data)

  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      <ScrollView
        contentContainerStyle={styles.pad}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      >
        <ChipRow options={KINDS} value={kind} onChange={setKind} showAll={false} />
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
          <EmptyState
            title={isQuotes ? 'No quotes' : 'No invoices'}
            message={isQuotes ? 'Create a quote from a priced enquiry.' : 'Create an invoice from a quote.'}
            icon="file-text"
          />
        ) : null}
        {isQuotes
          ? rows.map((r, i) => (
              <View key={String(r.id || i)} style={{ marginTop: 12 }}>
                <RecordCard
                  index={i}
                  icon="file-text-o"
                  badge={quotationDisplayId(r)}
                  title={clientLabel(clientMap[String(r.clientId)], dash(r.clientId))}
                  fields={[
                    { label: 'Status', value: dash(r.status) },
                    { label: 'Amount', value: formatMoney(r.finalAmount ?? r.total, r.currency || 'USD') },
                    { label: 'Enquiry', value: dash(r.enquiryId) },
                  ]}
                  onPress={() => router.push(`/quote/${encodeURIComponent(String(r.id))}`)}
                />
              </View>
            ))
          : rows.map((r, i) => (
              <View key={String(r.id || i)} style={{ marginTop: 12 }}>
                <RecordCard
                  index={i}
                  icon="file-text"
                  badge={invoiceDisplayId(r)}
                  title={clientLabel(clientMap[String(r.clientId)], dash(r.paymentStatus))}
                  fields={[
                    { label: 'Payment', value: dash(r.paymentStatus) },
                    { label: 'Total', value: formatMoney(r.totalAmount ?? r.total, r.currency || 'USD') },
                    { label: 'Due', value: dash(r.dueDate) },
                  ]}
                  onPress={() => router.push(`/invoice/${encodeURIComponent(String(r.id))}`)}
                />
              </View>
            ))}
      </ScrollView>
      <Fab
        label={isQuotes ? 'New quote' : 'New invoice'}
        onPress={() => router.push(isQuotes ? '/quote/new' : '/invoice/new')}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  pad: { padding: 16, paddingBottom: 96 },
})
