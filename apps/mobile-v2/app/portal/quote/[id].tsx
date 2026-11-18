import React from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { fetchPortalQuotation } from '../../../src/api/portal'
import { apiErrorMessage } from '../../../src/api/errors'
import { asArray } from '../../../src/utils/safe'
import { dash, formatMoney } from '../../../src/utils/format'
import { useTheme } from '../../../src/theme/ThemeProvider'
import { Card } from '../../../src/components/Card'
import { FieldRow } from '../../../src/components/FieldRow'
import { ErrorRetry } from '../../../src/components/ErrorRetry'
import { Screen } from '../../../src/components/Screen'
import { SectionHeader } from '../../../src/components/SectionHeader'

export default function PortalQuoteDetail() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { tokens } = useTheme()
  const q = useQuery({
    queryKey: ['portal', 'quotation', id],
    queryFn: () => fetchPortalQuotation(String(id)),
    enabled: Boolean(id),
  })

  if (q.isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: tokens.bg }]}>
        <ActivityIndicator color={tokens.primary} />
      </View>
    )
  }
  if (q.isError) {
    return <ErrorRetry message={apiErrorMessage(q.error)} onRetry={() => void q.refetch()} />
  }
  const r = q.data || {}
  const lines = asArray<Record<string, any>>(r.lineItems || r.lines)

  return (
    <Screen>
      <Text style={[styles.kicker, { color: tokens.primary, fontFamily: tokens.fontMono }]}>
        {dash(r.quoteId)}
      </Text>
      <Text style={[styles.hero, { color: tokens.text, fontFamily: tokens.fontSansBold }]}>
        {dash(r.status)}
      </Text>
      <Card>
        <FieldRow label="Enquiry ID" value={r.enquiryId} />
        <FieldRow label="Status" value={r.status} />
        <FieldRow label="Amount" value={formatMoney(r.finalAmount, r.currency || 'USD')} />
        <FieldRow label="Valid until" value={r.validUntil} />
        <FieldRow label="Origin" value={[r.originCity, r.originCountry].filter(Boolean).join(', ')} />
        <FieldRow label="Destination" value={[r.destCity, r.destCountry].filter(Boolean).join(', ')} />
      </Card>
      {lines.length ? <SectionHeader title="Line items" /> : null}
      {lines.map((li, i) => (
        <Card key={String(li.id || i)} index={i}>
          <FieldRow label="Description" value={li.description || li.label} />
          <FieldRow label="Amount" value={formatMoney(li.amount ?? li.total, li.currency || r.currency)} />
        </Card>
      ))}
    </Screen>
  )
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  kicker: { fontSize: 10, fontWeight: '700', letterSpacing: 1.6 },
  hero: { fontSize: 24, fontWeight: '800', marginBottom: 8 },
})
