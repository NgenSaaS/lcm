import React, { useState } from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { deleteInvoice, fetchInvoice, updateInvoice } from '../../src/api/documents'
import { apiErrorMessage } from '../../src/api/errors'
import { isConflictError } from '../../src/api/client'
import {
  PAYMENT_STATUS_OPTIONS,
  buildInvoicePayload,
  invoiceDisplayId,
  mapInvoiceToDraft,
} from '../../src/domain/invoice'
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

export default function InvoiceDetail() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { tokens } = useTheme()
  const router = useRouter()
  const qc = useQueryClient()
  const [edit, setEdit] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const [draft, setDraft] = useState(mapInvoiceToDraft({}))
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState('')

  const q = useQuery({
    queryKey: ['invoice', id],
    queryFn: () => fetchInvoice(String(id)),
    enabled: Boolean(id),
  })

  const save = useMutation({
    mutationFn: () => updateInvoice(String(id), buildInvoicePayload(draft)),
    onSuccess: async () => {
      hapticSave()
      setEdit(false)
      await qc.invalidateQueries({ queryKey: ['invoice', id] })
      await qc.invalidateQueries({ queryKey: ['invoices'] })
    },
    onError: (e) => {
      if (isConflictError(e)) setConflict(e.detail || '')
      else setError(apiErrorMessage(e, 'Could not save invoice'))
    },
  })

  const remove = useMutation({
    mutationFn: () => deleteInvoice(String(id)),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['invoices'] })
      router.back()
    },
    onError: (e) => setError(apiErrorMessage(e, 'Could not delete invoice')),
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

  return (
    <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Text style={[styles.kicker, { color: tokens.primary, fontFamily: tokens.fontMono }]}>
        {invoiceDisplayId(r)}
      </Text>
      <Text style={[styles.hero, { color: tokens.text, fontFamily: tokens.fontSansBold }]}>
        {dash(r.paymentStatus)}
      </Text>
      <Card>
        <FieldRow label="Client" value={r.clientId} />
        <FieldRow label="Quote" value={r.quoteId} />
        <FieldRow label="Total" value={formatMoney(r.totalAmount, r.currency || 'USD')} />
        <FieldRow label="Paid" value={formatMoney(r.paidAmount, r.currency || 'USD')} />
        <FieldRow label="Due" value={r.dueDate} />
        <FieldRow label="Billing" value={r.billingAddress} />
      </Card>
      {items.length ? <SectionHeader title="Line items" /> : null}
      {items.map((it, i) => (
        <Card key={String(it.id || i)} index={i}>
          <FieldRow label="Item" value={it.name || it.description} />
          <FieldRow label="Amount" value={formatMoney(it.price ?? it.amount ?? it.lineTotal)} />
        </Card>
      ))}
      {error ? <Text style={{ color: tokens.danger }}>{error}</Text> : null}
      <PrimaryButton
        label="Edit invoice"
        onPress={() => {
          setDraft(mapInvoiceToDraft(r))
          setEdit(true)
        }}
      />
      <View style={{ height: 8 }} />
      <DangerButton label="Delete invoice" onPress={() => setConfirmDel(true)} />

      <BottomSheet visible={edit} title="Edit invoice" onClose={() => setEdit(false)}>
        <FormLabel>BILLING ADDRESS</FormLabel>
        <FormInput
          value={draft.billingAddress}
          onChangeText={(billingAddress) => setDraft((d) => ({ ...d, billingAddress }))}
          multiline
        />
        <FormLabel>DUE DATE</FormLabel>
        <FormInput
          value={draft.dueDate}
          onChangeText={(dueDate) => setDraft((d) => ({ ...d, dueDate }))}
          placeholder="YYYY-MM-DD"
        />
        <DocLineEditor items={draft.items} onChange={(items) => setDraft((d) => ({ ...d, items }))} />
        <FormLabel>PAID AMOUNT</FormLabel>
        <FormInput
          value={draft.paidAmount}
          onChangeText={(paidAmount) => setDraft((d) => ({ ...d, paidAmount }))}
          keyboardType="decimal-pad"
        />
        {PAYMENT_STATUS_OPTIONS.map((s) => (
          <SecondaryButton key={s} label={s} onPress={() => setDraft((d) => ({ ...d, paymentStatus: s }))} />
        ))}
        <View style={{ marginTop: 12 }}>
          <PrimaryButton label="Save" onPress={() => save.mutate()} loading={save.isPending} />
        </View>
      </BottomSheet>
      <BottomSheet visible={confirmDel} title="Delete invoice?" onClose={() => setConfirmDel(false)}>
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
