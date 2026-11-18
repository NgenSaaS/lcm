import React, { useState } from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { useMutation, useQuery } from '@tanstack/react-query'
import * as Linking from 'expo-linking'
import * as FileSystem from 'expo-file-system/legacy'
import * as Sharing from 'expo-sharing'
import {
  createPortalInvoicePaymentLink,
  downloadPortalInvoiceDocument,
  fetchPortalInvoice,
} from '../../../src/api/portal'
import { apiErrorMessage } from '../../../src/api/errors'
import { asArray } from '../../../src/utils/safe'
import { dash, formatMoney } from '../../../src/utils/format'
import { useTheme } from '../../../src/theme/ThemeProvider'
import { Card } from '../../../src/components/Card'
import { FieldRow } from '../../../src/components/FieldRow'
import { ErrorRetry } from '../../../src/components/ErrorRetry'
import { Screen } from '../../../src/components/Screen'
import { SectionHeader } from '../../../src/components/SectionHeader'
import { PrimaryButton, SecondaryButton } from '../../../src/components/FormControls'

export default function PortalInvoiceDetail() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { tokens } = useTheme()
  const [actionError, setActionError] = useState('')
  const q = useQuery({
    queryKey: ['portal', 'invoice', id],
    queryFn: () => fetchPortalInvoice(String(id)),
    enabled: Boolean(id),
  })

  const pay = useMutation({
    mutationFn: () => createPortalInvoicePaymentLink(String(id)),
    onSuccess: async (link) => {
      setActionError('')
      const url = link?.paymentUrl
      if (!url) {
        setActionError('Payment is not available yet')
        return
      }
      await Linking.openURL(url)
    },
    onError: (e) => setActionError(apiErrorMessage(e, 'Payment failed')),
  })

  const download = useMutation({
    mutationFn: async (kind: 'invoice' | 'bl') => {
      const { base64, filename } = await downloadPortalInvoiceDocument(String(id), kind)
      const path = `${FileSystem.cacheDirectory || ''}${filename}`
      await FileSystem.writeAsStringAsync(path, base64, {
        encoding: FileSystem.EncodingType.Base64,
      })
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(path, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' })
      } else {
        throw new Error('Sharing is not available on this device')
      }
    },
    onError: (e) => setActionError(apiErrorMessage(e, 'Download failed')),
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
  const lines = asArray<Record<string, any>>(r.lineItems || r.lines || r.items)
  const unpaid = String(r.paymentStatus || '') !== 'Paid'

  return (
    <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Text style={[styles.kicker, { color: tokens.primary, fontFamily: tokens.fontMono }]}>
        {dash(r.invoiceId)}
      </Text>
      <Text style={[styles.hero, { color: tokens.text, fontFamily: tokens.fontSansBold }]}>
        {dash(r.paymentStatus)}
      </Text>
      <Card>
        <FieldRow label="Invoice ID" value={r.invoiceId} />
        <FieldRow label="Payment" value={r.paymentStatus} />
        <FieldRow label="Total" value={formatMoney(r.totalAmount, r.currency || 'USD')} />
        <FieldRow label="Due" value={r.dueDate} />
        <FieldRow label="Enquiry ID" value={r.enquiryId} />
      </Card>
      {lines.length ? <SectionHeader title="Line items" /> : null}
      {lines.map((li, i) => (
        <Card key={String(li.id || i)} index={i}>
          <FieldRow label="Description" value={li.description || li.label || li.name} />
          <FieldRow
            label="Amount"
            value={formatMoney(li.amount ?? li.total ?? li.lineTotal ?? li.price, li.currency || r.currency)}
          />
        </Card>
      ))}
      {actionError ? <Text style={{ color: tokens.danger }}>{actionError}</Text> : null}
      {unpaid ? (
        <PrimaryButton
          label="Pay invoice"
          onPress={() => pay.mutate()}
          loading={pay.isPending}
        />
      ) : null}
      <View style={{ height: 8 }} />
      <SecondaryButton
        label="Download PDF"
        onPress={() => download.mutate('invoice')}
        disabled={download.isPending}
      />
      <View style={{ height: 8 }} />
      <SecondaryButton
        label="Download BL"
        onPress={() => download.mutate('bl')}
        disabled={download.isPending}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  kicker: { fontSize: 10, fontWeight: '700', letterSpacing: 1.6 },
  hero: { fontSize: 24, fontWeight: '800', marginBottom: 8 },
})
