import React from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { fetchPortalShipment } from '../../../src/api/portal'
import { apiErrorMessage } from '../../../src/api/errors'
import { asArray } from '../../../src/utils/safe'
import { dash } from '../../../src/utils/format'
import { useTheme } from '../../../src/theme/ThemeProvider'
import { Card } from '../../../src/components/Card'
import { FieldRow } from '../../../src/components/FieldRow'
import { ErrorRetry } from '../../../src/components/ErrorRetry'
import { Screen } from '../../../src/components/Screen'
import { SectionHeader } from '../../../src/components/SectionHeader'

export default function PortalShipmentDetail() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { tokens } = useTheme()
  const q = useQuery({
    queryKey: ['portal', 'shipment', id],
    queryFn: () => fetchPortalShipment(String(id)),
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
  const milestones = asArray<Record<string, any>>(r.milestones || r.events || r.timeline)

  return (
    <Screen>
      <Text style={[styles.kicker, { color: tokens.primary, fontFamily: tokens.fontMono }]}>
        Tracking {dash(r.trackingPublicId)}
      </Text>
      <Text style={[styles.hero, { color: tokens.text, fontFamily: tokens.fontSansBold }]}>
        {dash(r.statusLabel || r.statusCode)}
      </Text>
      <Card>
        <FieldRow label="Location" value={r.locationLabel} />
        <FieldRow label="Updated" value={r.lastStatusAt} />
        <FieldRow label="Invoice" value={r.invoiceId} />
        <FieldRow label="Origin" value={[r.originCity, r.originCountry].filter(Boolean).join(', ')} />
        <FieldRow label="Destination" value={[r.destCity, r.destCountry].filter(Boolean).join(', ')} />
      </Card>
      {milestones.length ? <SectionHeader title="Milestones" /> : null}
      {milestones.map((m, i) => (
        <Card key={String(m.id || i)} index={i}>
          <FieldRow label="Status" value={m.statusLabel || m.label || m.status} />
          <FieldRow label="Location" value={m.locationLabel || m.location} />
          <FieldRow label="At" value={m.at || m.timestamp || m.occurredAt} />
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
