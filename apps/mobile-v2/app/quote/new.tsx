import React, { useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchEnquiry, listClients, listEnquiries } from '../../src/api/crm'
import { createQuotation } from '../../src/api/documents'
import { apiErrorMessage } from '../../src/api/errors'
import { isConflictError } from '../../src/api/client'
import { clientLabel } from '../../src/domain/enquiry'
import {
  QUOTE_STATUS_OPTIONS,
  QuotationDraft,
  buildQuotationPayload,
  calcQuoteTotals,
  collectEnquiryPriceRows,
  defaultPriceSelections,
  emptyQuotationDraft,
  itemsFromEnquirySelections,
} from '../../src/domain/quotation'
import { asArray } from '../../src/utils/safe'
import { formatMoney } from '../../src/utils/format'
import { useTheme } from '../../src/theme/ThemeProvider'
import { Screen } from '../../src/components/Screen'
import { Card } from '../../src/components/Card'
import { FormInput, FormLabel, PrimaryButton } from '../../src/components/FormControls'
import { DocLineEditor } from '../../src/components/DocLineEditor'
import { ConflictModal } from '../../src/components/ConflictModal'
import { hapticSave, hapticTap } from '../../src/ui/haptics'

export default function NewQuote() {
  const { enquiryId: enquiryIdParam } = useLocalSearchParams<{ enquiryId?: string }>()
  const { tokens } = useTheme()
  const router = useRouter()
  const qc = useQueryClient()
  const [draft, setDraft] = useState<QuotationDraft>(() => ({
    ...emptyQuotationDraft(),
    enquiryId: enquiryIdParam || '',
  }))
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState('')
  const [clientPick, setClientPick] = useState('')
  const [selections, setSelections] = useState<Record<string, string>>({})

  const clients = useQuery({ queryKey: ['clients'], queryFn: () => listClients() })
  const enquiries = useQuery({ queryKey: ['enquiries'], queryFn: () => listEnquiries() })
  const enquiryQ = useQuery({
    queryKey: ['enquiry', draft.enquiryId],
    queryFn: () => fetchEnquiry(draft.enquiryId),
    enabled: Boolean(draft.enquiryId),
  })

  React.useEffect(() => {
    if (!enquiryIdParam || !enquiries.data) return
    const en = asArray<Record<string, any>>(enquiries.data).find((e) => String(e.id) === enquiryIdParam)
    if (en) setDraft((d) => ({ ...d, clientId: String(en.clientId || d.clientId), enquiryId: String(en.id) }))
  }, [enquiryIdParam, enquiries.data])

  const priceRows = useMemo(
    () => (enquiryQ.data ? collectEnquiryPriceRows(enquiryQ.data) : []),
    [enquiryQ.data],
  )

  React.useEffect(() => {
    if (!priceRows.length) return
    const next = defaultPriceSelections(priceRows)
    setSelections(next)
    setDraft((d) => ({ ...d, items: itemsFromEnquirySelections(priceRows, next) }))
  }, [priceRows])

  const totals = calcQuoteTotals(draft.items, Number(draft.discount) || 0)
  const clientChoices = asArray<Record<string, any>>(clients.data)
    .filter((c) => {
      const needle = clientPick.trim().toLowerCase()
      if (!needle) return true
      return `${c.clientName || ''} ${c.companyName || ''}`.toLowerCase().includes(needle)
    })
    .slice(0, 10)
  const enquiryChoices = asArray<Record<string, any>>(enquiries.data).filter(
    (e) => !draft.clientId || String(e.clientId) === draft.clientId,
  )

  const create = useMutation({
    mutationFn: () => createQuotation(buildQuotationPayload(draft)),
    onSuccess: async (row) => {
      hapticSave()
      await qc.invalidateQueries({ queryKey: ['quotations'] })
      router.replace(`/quote/${encodeURIComponent(String(row.id || ''))}`)
    },
    onError: (e) => {
      if (isConflictError(e)) setConflict(e.detail || '')
      else setError(apiErrorMessage(e, 'Could not create quote'))
    },
  })

  const onSave = () => {
    setError('')
    if (!draft.clientId) return setError('Pick a client')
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
            setDraft((d) => ({ ...d, clientId: String(c.id), enquiryId: d.clientId === String(c.id) ? d.enquiryId : '' }))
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

      <FormLabel>ENQUIRY</FormLabel>
      {enquiryChoices.slice(0, 12).map((e) => (
        <Pressable
          key={String(e.id)}
          onPress={() => {
            hapticTap()
            setDraft((d) => ({ ...d, enquiryId: String(e.id), clientId: String(e.clientId || d.clientId) }))
          }}
          style={[
            styles.pick,
            {
              borderColor: draft.enquiryId === String(e.id) ? tokens.primary : tokens.border,
              backgroundColor: draft.enquiryId === String(e.id) ? tokens.primarySoft : tokens.bg,
            },
          ]}
        >
          <Text style={{ color: tokens.text, fontWeight: '600' }}>
            {e.enquiryId || e.id} · {clientLabel(e)}
          </Text>
        </Pressable>
      ))}

      {priceRows.some((r) => r.options.length > 1)
        ? priceRows.map((row) => (
            <Card key={row.lineItemId} style={{ marginTop: 12 }}>
              <Text style={{ color: tokens.text, fontWeight: '700' }}>{row.description}</Text>
              {row.options.map((opt) => {
                const on = selections[row.lineItemId] === opt.key
                return (
                  <Pressable
                    key={opt.key}
                    onPress={() => {
                      hapticTap()
                      const next = { ...selections, [row.lineItemId]: opt.key }
                      setSelections(next)
                      setDraft((d) => ({ ...d, items: itemsFromEnquirySelections(priceRows, next) }))
                    }}
                    style={{ minHeight: 44, justifyContent: 'center' }}
                  >
                    <Text style={{ color: on ? tokens.primary : tokens.text, fontWeight: on ? '700' : '500' }}>
                      {opt.label} · {formatMoney(opt.amount, opt.currency)}
                    </Text>
                  </Pressable>
                )
              })}
            </Card>
          ))
        : null}

      <DocLineEditor items={draft.items} onChange={(items) => setDraft((d) => ({ ...d, items }))} />
      <FormLabel>DISCOUNT</FormLabel>
      <FormInput
        value={draft.discount}
        onChangeText={(discount) => setDraft((d) => ({ ...d, discount }))}
        keyboardType="decimal-pad"
      />
      <FormLabel>STATUS</FormLabel>
      <View style={styles.wrap}>
        {QUOTE_STATUS_OPTIONS.map((s) => {
          const on = draft.status === s
          return (
            <Pressable
              key={s}
              onPress={() => setDraft((d) => ({ ...d, status: s }))}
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
        Total {formatMoney(totals.finalAmount)}
      </Text>
      {error ? <Text style={{ color: tokens.danger, marginTop: 8 }}>{error}</Text> : null}
      <View style={{ marginTop: 16 }}>
        <PrimaryButton label="Save quote" onPress={onSave} loading={create.isPending} />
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
