import React, { useState } from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { deleteQuotation, fetchQuotation, updateQuotation } from '../../src/api/documents'
import { apiErrorMessage } from '../../src/api/errors'
import { isConflictError } from '../../src/api/client'
import {
  QUOTE_STATUS_OPTIONS,
  buildQuotationPayload,
  calcQuoteTotals,
  mapQuotationToDraft,
  quotationDisplayId,
} from '../../src/domain/quotation'
import { asArray } from '../../src/utils/safe'
import { dash, formatMoney } from '../../src/utils/format'
import { useTheme } from '../../src/theme/ThemeProvider'
import { Screen } from '../../src/components/Screen'
import { Card } from '../../src/components/Card'
import { FieldRow } from '../../src/components/FieldRow'
import { ErrorRetry } from '../../src/components/ErrorRetry'
import { SectionHeader } from '../../src/components/SectionHeader'
import { BottomSheet } from '../../src/components/BottomSheet'
import {
  DangerButton,
  FormInput,
  FormLabel,
  PrimaryButton,
  SecondaryButton,
} from '../../src/components/FormControls'
import { DocLineEditor } from '../../src/components/DocLineEditor'
import { ConflictModal } from '../../src/components/ConflictModal'
import { hapticSave } from '../../src/ui/haptics'

export default function QuoteDetail() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { tokens } = useTheme()
  const router = useRouter()
  const qc = useQueryClient()
  const [edit, setEdit] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const [draft, setDraft] = useState(mapQuotationToDraft({}))
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState('')

  const q = useQuery({
    queryKey: ['quotation', id],
    queryFn: () => fetchQuotation(String(id)),
    enabled: Boolean(id),
  })

  const save = useMutation({
    mutationFn: () => updateQuotation(String(id), buildQuotationPayload(draft)),
    onSuccess: async () => {
      hapticSave()
      setEdit(false)
      await qc.invalidateQueries({ queryKey: ['quotation', id] })
      await qc.invalidateQueries({ queryKey: ['quotations'] })
    },
    onError: (e) => {
      if (isConflictError(e)) setConflict(e.detail || '')
      else setError(apiErrorMessage(e, 'Could not save quote'))
    },
  })

  const remove = useMutation({
    mutationFn: () => deleteQuotation(String(id)),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['quotations'] })
      router.back()
    },
    onError: (e) => setError(apiErrorMessage(e, 'Could not delete quote')),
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
  const items = asArray<Record<string, any>>(r.items || r.lineItems)
  const totals = calcQuoteTotals(
    items.map((it) => ({
      name: String(it.name || it.description || ''),
      quantity: Number(it.quantity) || 0,
      price: Number(it.price ?? it.amount) || 0,
      taxPercent: Number(it.taxPercent) || 0,
    })),
    Number(r.discount) || 0,
  )

  return (
    <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Text style={[styles.kicker, { color: tokens.primary, fontFamily: tokens.fontMono }]}>
        {quotationDisplayId(r)}
      </Text>
      <Text style={[styles.hero, { color: tokens.text, fontFamily: tokens.fontSansBold }]}>
        {dash(r.status)}
      </Text>
      <Card>
        <FieldRow label="Client" value={r.clientId} />
        <FieldRow label="Enquiry" value={r.enquiryId} />
        <FieldRow label="Status" value={r.status} />
        <FieldRow label="Total" value={formatMoney(r.finalAmount ?? totals.finalAmount)} />
        <FieldRow label="Discount" value={formatMoney(r.discount)} />
      </Card>
      {items.length ? <SectionHeader title="Line items" /> : null}
      {items.map((it, i) => (
        <Card key={String(it.id || i)} index={i}>
          <FieldRow label="Item" value={it.name || it.description} />
          <FieldRow label="Qty" value={it.quantity} />
          <FieldRow label="Price" value={formatMoney(it.price ?? it.amount)} />
        </Card>
      ))}
      {error ? <Text style={{ color: tokens.danger }}>{error}</Text> : null}
      <PrimaryButton
        label="Edit quote"
        onPress={() => {
          setDraft(mapQuotationToDraft(r))
          setEdit(true)
        }}
      />
      <View style={{ height: 8 }} />
      <PrimaryButton
        label="Create invoice"
        onPress={() => router.push(`/invoice/new?quoteId=${encodeURIComponent(String(r.id))}`)}
      />
      <View style={{ height: 8 }} />
      <DangerButton label="Delete quote" onPress={() => setConfirmDel(true)} />

      <BottomSheet visible={edit} title="Edit quote" onClose={() => setEdit(false)}>
        <DocLineEditor items={draft.items} onChange={(items) => setDraft((d) => ({ ...d, items }))} />
        <FormLabel>DISCOUNT</FormLabel>
        <FormInput
          value={draft.discount}
          onChangeText={(discount) => setDraft((d) => ({ ...d, discount }))}
          keyboardType="decimal-pad"
        />
        <FormLabel>STATUS</FormLabel>
        {QUOTE_STATUS_OPTIONS.map((s) => (
          <SecondaryButton
            key={s}
            label={s}
            onPress={() => setDraft((d) => ({ ...d, status: s }))}
          />
        ))}
        <View style={{ marginTop: 12 }}>
          <PrimaryButton label="Save" onPress={() => save.mutate()} loading={save.isPending} />
        </View>
      </BottomSheet>
      <BottomSheet visible={confirmDel} title="Delete quote?" onClose={() => setConfirmDel(false)}>
        <DangerButton label="Delete" onPress={() => remove.mutate()} loading={remove.isPending} />
      </BottomSheet>
      <ConflictModal
        visible={Boolean(conflict)}
        detail={conflict}
        onOverwrite={() => {
          setConflict('')
          save.mutate()
        }}
        onDiscard={() => setConflict('')}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  kicker: { fontSize: 10, fontWeight: '700', letterSpacing: 1.6 },
  hero: { fontSize: 24, fontWeight: '800', marginBottom: 8 },
})
