import React, { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { listClients } from '../../src/api/crm'
import { createInvoice, fetchQuotation, listQuotations } from '../../src/api/documents'
import { apiErrorMessage } from '../../src/api/errors'
import { isConflictError } from '../../src/api/client'
import { clientLabel } from '../../src/domain/enquiry'
import {
  InvoiceDraft,
  PAYMENT_STATUS_OPTIONS,
  buildInvoicePayload,
  calcInvoiceTotals,
  draftFromQuote,
  emptyInvoiceDraft,
} from '../../src/domain/invoice'
import { asArray } from '../../src/utils/safe'
import { formatMoney } from '../../src/utils/format'
import { useTheme } from '../../src/theme/ThemeProvider'
import { Screen } from '../../src/components/Screen'
import { FormInput, FormLabel, PrimaryButton } from '../../src/components/FormControls'
import { DocLineEditor } from '../../src/components/DocLineEditor'
import { ConflictModal } from '../../src/components/ConflictModal'
import { hapticSave, hapticTap } from '../../src/ui/haptics'

export default function NewInvoice() {
  const { quoteId: quoteIdParam } = useLocalSearchParams<{ quoteId?: string }>()
  const { tokens } = useTheme()
  const router = useRouter()
  const qc = useQueryClient()
  const [draft, setDraft] = useState<InvoiceDraft>(() => ({
    ...emptyInvoiceDraft(),
    quoteId: quoteIdParam || '',
  }))
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState('')
  const [clientPick, setClientPick] = useState('')

  const clients = useQuery({ queryKey: ['clients'], queryFn: () => listClients() })
  const quotes = useQuery({ queryKey: ['quotations'], queryFn: () => listQuotations() })
  const quoteQ = useQuery({
    queryKey: ['quotation', draft.quoteId],
    queryFn: () => fetchQuotation(draft.quoteId),
    enabled: Boolean(draft.quoteId),
  })

  React.useEffect(() => {
    if (!quoteQ.data) return
    setDraft((d) => ({ ...draftFromQuote(quoteQ.data), invoiceId: d.invoiceId, dueDate: d.dueDate }))
  }, [quoteQ.data])

  const clientChoices = asArray<Record<string, any>>(clients.data)
    .filter((c) => {
      const needle = clientPick.trim().toLowerCase()
      if (!needle) return true
      return `${c.clientName || ''} ${c.companyName || ''}`.toLowerCase().includes(needle)
    })
    .slice(0, 10)
  const quoteChoices = asArray<Record<string, any>>(quotes.data).filter(
    (q) => !draft.clientId || String(q.clientId) === draft.clientId,
  )
  const total = calcInvoiceTotals(draft.items)

  const create = useMutation({
    mutationFn: () => createInvoice(buildInvoicePayload(draft)),
    onSuccess: async (row) => {
      hapticSave()
      await qc.invalidateQueries({ queryKey: ['invoices'] })
      router.replace(`/invoice/${encodeURIComponent(String(row.id || ''))}`)
    },
    onError: (e) => {
      if (isConflictError(e)) setConflict(e.detail || '')
      else setError(apiErrorMessage(e, 'Could not create invoice'))
    },
  })

  const onSave = () => {
    setError('')
    if (!draft.clientId) return setError('Pick a client')
    if (!draft.billingAddress.trim()) return setError('Billing address is required')
    if (!draft.items.some((it) => it.name.trim())) return setError('Add at least one line item')
    create.mutate()
  }

  return (
    <Screen>
      <FormLabel>CLIENT</FormLabel>
      <FormInput value={clientPick} onChangeText={setClientPick} placeholder="Search clients" />
      {clientChoices.map((c) => (
        <Pressable
          key={String(c.id)}
          onPress={() => {
            hapticTap()
            setDraft((d) => ({ ...d, clientId: String(c.id) }))
          }}
          style={[
            styles.pick,
            {
              borderColor: draft.clientId === String(c.id) ? tokens.primary : tokens.border,
              backgroundColor: draft.clientId === String(c.id) ? tokens.primarySoft : tokens.bg,
            },
          ]}
        >
          <Text style={{ color: tokens.text, fontWeight: '600' }}>{clientLabel(c)}</Text>
        </Pressable>
      ))}
      <FormLabel>QUOTE</FormLabel>
      {quoteChoices.slice(0, 12).map((q) => (
        <Pressable
          key={String(q.id)}
          onPress={() => {
            hapticTap()
            setDraft((d) => ({ ...d, quoteId: String(q.id), clientId: String(q.clientId || d.clientId) }))
          }}
          style={[
            styles.pick,
            {
              borderColor: draft.quoteId === String(q.id) ? tokens.primary : tokens.border,
              backgroundColor: draft.quoteId === String(q.id) ? tokens.primarySoft : tokens.bg,
            },
          ]}
        >
          <Text style={{ color: tokens.text, fontWeight: '600' }}>{q.quoteId || q.id}</Text>
        </Pressable>
      ))}
      <FormLabel>BILLING ADDRESS</FormLabel>
      <FormInput
        value={draft.billingAddress}
        onChangeText={(billingAddress) => setDraft((d) => ({ ...d, billingAddress }))}
        multiline
        placeholder="Street, city, country"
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
      <FormLabel>PAYMENT STATUS</FormLabel>
      <View style={styles.wrap}>
        {PAYMENT_STATUS_OPTIONS.map((s) => {
          const on = draft.paymentStatus === s
          return (
            <Pressable
              key={s}
              onPress={() => setDraft((d) => ({ ...d, paymentStatus: s }))}
              style={[
                styles.chip,
                {
                  borderColor: on ? tokens.primary : tokens.border,
                  backgroundColor: on ? tokens.primarySoft : tokens.bg,
                },
              ]}
            >
              <Text style={{ color: on ? tokens.primary : tokens.textMuted, fontWeight: '700' }}>{s}</Text>
            </Pressable>
          )
        })}
      </View>
      <Text style={{ color: tokens.text, fontWeight: '700', marginTop: 12 }}>
        Total {formatMoney(total)}
      </Text>
      {error ? <Text style={{ color: tokens.danger, marginTop: 8 }}>{error}</Text> : null}
      <View style={{ marginTop: 16 }}>
        <PrimaryButton label="Save invoice" onPress={onSave} loading={create.isPending} />
      </View>
      <ConflictModal
        visible={Boolean(conflict)}
        detail={conflict}
        onOverwrite={() => {
          setConflict('')
          create.mutate()
        }}
        onDiscard={() => setConflict('')}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  pick: {
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    minHeight: 44,
    marginTop: 8,
    justifyContent: 'center',
  },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  chip: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 8,
    minHeight: 36,
    justifyContent: 'center',
  },
})
