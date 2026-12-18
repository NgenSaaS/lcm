import React, { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../../../src/auth/AuthContext'
import { fetchEnquiry, updateEnquiry } from '../../../src/api/crm'
import { apiErrorMessage } from '../../../src/api/errors'
import { isConflictError } from '../../../src/api/client'
import {
  clientLabel,
  defaultPriceOptionLabel,
  enquiryDisplayId,
  getPricesForLine,
  laneLabel,
  relabelUserPriceRows,
  serviceLabel,
  visiblePricingLines,
} from '../../../src/domain/enquiry'
import { asArray } from '../../../src/utils/safe'
import { useTheme } from '../../../src/theme/ThemeProvider'
import { Card } from '../../../src/components/Card'
import { FieldRow } from '../../../src/components/FieldRow'
import { ErrorRetry } from '../../../src/components/ErrorRetry'
import { Screen } from '../../../src/components/Screen'
import { FormInput, FormLabel, PrimaryButton } from '../../../src/components/FormControls'
import { ConflictModal } from '../../../src/components/ConflictModal'
import { hapticSave, hapticTap } from '../../../src/ui/haptics'

type PriceRow = { id: string; label: string; amount: string; currency: string }

function uid() {
  return `po_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

function newPriceRow(lineItem: Record<string, any>, index: number): PriceRow {
  return {
    id: uid(),
    label: defaultPriceOptionLabel(index, lineItem?.description),
    amount: '',
    currency: 'USD',
  }
}

export default function PricingJob() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { tokens } = useTheme()
  const { user } = useAuth()
  const qc = useQueryClient()
  const userId = String(user?.id || '')
  const [draft, setDraft] = useState<Record<string, PriceRow[]>>({})
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState('')

  const q = useQuery({
    queryKey: ['enquiry', id],
    queryFn: () => fetchEnquiry(String(id)),
    enabled: Boolean(id),
  })

  const enquiry = q.data
  const lines = useMemo(
    () => (enquiry ? visiblePricingLines(enquiry, userId) : []),
    [enquiry, userId],
  )

  useEffect(() => {
    if (!enquiry || !userId) return
    const next: Record<string, PriceRow[]> = {}
    for (const li of visiblePricingLines(enquiry, userId)) {
      const existing = getPricesForLine(enquiry, userId, String(li.id))
      next[String(li.id)] = existing.length
        ? existing.map((p, idx) => ({
            id: String(p.id || uid()),
            label: String(p.label || '').trim() || defaultPriceOptionLabel(idx, li.description),
            amount: String(p.amount ?? ''),
            currency: String(p.currency || 'USD'),
          }))
        : [newPriceRow(li, 0)]
    }
    setDraft(next)
  }, [enquiry, userId])

  const save = useMutation({
    mutationFn: async () => {
      const pricingByUser = JSON.parse(JSON.stringify(enquiry?.pricingByUser || {}))
      if (!pricingByUser[userId]) pricingByUser[userId] = {}
      for (const li of lines) {
        const rows = draft[String(li.id)] || []
        const cleaned = relabelUserPriceRows(
          rows.filter((r) => String(r.label || '').trim() || Number(r.amount) > 0),
          li.description,
        ).map((r) => ({
          id: r.id || uid(),
          label: String(r.label || '').trim(),
          amount: Number(r.amount) || 0,
          currency: r.currency || 'USD',
        }))
        pricingByUser[userId][String(li.id)] = cleaned
      }
      return updateEnquiry(String(id), { pricingByUser })
    },
    onSuccess: async () => {
      hapticSave()
      setError('')
      setConflict('')
      await qc.invalidateQueries({ queryKey: ['enquiry', id] })
      await qc.invalidateQueries({ queryKey: ['enquiries'] })
    },
    onError: (e) => {
      if (isConflictError(e)) setConflict(e.detail || '')
      else setError(apiErrorMessage(e, 'Could not save pricing'))
    },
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
  if (!enquiry) return null

  return (
    <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Text style={[styles.kicker, { color: tokens.primary, fontFamily: tokens.fontMono }]}>
        {enquiryDisplayId(enquiry)}
      </Text>
      <Text style={[styles.hero, { color: tokens.text, fontFamily: tokens.fontSansBold }]}>
        Line-item pricing
      </Text>
      <Card>
        <FieldRow label="Client" value={clientLabel(enquiry)} />
        <FieldRow label="Lane" value={laneLabel(enquiry)} />
        <FieldRow label="Service" value={serviceLabel(enquiry)} />
        <FieldRow label="Cargo" value={enquiry.commodityDescription || enquiry.description} />
      </Card>
      <Text style={{ color: tokens.textMuted, marginBottom: 8 }}>
        Add one or more price options per line (label, amount, currency).
      </Text>

      {lines.length === 0 ? (
        <Card>
          <Text style={{ color: tokens.textMuted }}>
            No line items assigned to this pricing user for this enquiry.
          </Text>
        </Card>
      ) : null}

      {lines.map((li, liIdx) => {
        const lid = String(li.id)
        const rows = draft[lid] || [newPriceRow(li, 0)]
        return (
          <Card key={lid} index={liIdx}>
            <FieldRow label="Line" value={String(li.description || '(no description)')} />
            <FieldRow label="Qty" value={String(li.quantity ?? 1)} />
            {rows.map((row, idx) => (
              <View key={row.id || idx} style={[styles.option, { borderColor: tokens.border }]}>
                <Text style={[styles.optNo, { color: tokens.primary, fontFamily: tokens.fontMono }]}>
                  {idx + 1}
                </Text>
                <FormLabel>LABEL</FormLabel>
                <FormInput
                  value={row.label}
                  onChangeText={(label) =>
                    setDraft((d) => {
                      const next = [...(d[lid] || [])]
                      next[idx] = { ...next[idx], label }
                      return { ...d, [lid]: next }
                    })
                  }
                  placeholder={defaultPriceOptionLabel(idx, li.description)}
                />
                <FormLabel>AMOUNT</FormLabel>
                <FormInput
                  value={row.amount}
                  onChangeText={(amount) =>
                    setDraft((d) => {
                      const next = [...(d[lid] || [])]
                      next[idx] = { ...next[idx], amount }
                      return { ...d, [lid]: next }
                    })
                  }
                  keyboardType="decimal-pad"
                  placeholder="Amount"
                />
                <FormLabel>CURRENCY</FormLabel>
                <FormInput
                  value={row.currency}
                  onChangeText={(currency) =>
                    setDraft((d) => {
                      const next = [...(d[lid] || [])]
                      next[idx] = { ...next[idx], currency }
                      return { ...d, [lid]: next }
                    })
                  }
                  autoCapitalize="characters"
                  placeholder="USD"
                />
                <Pressable
                  onPress={() => {
                    hapticTap()
                    setDraft((d) => {
                      const filtered = (d[lid] || []).filter((_, i) => i !== idx)
                      const next = filtered.length
                        ? (relabelUserPriceRows(filtered, li.description) as PriceRow[])
                        : [newPriceRow(li, 0)]
                      return { ...d, [lid]: next }
                    })
                  }}
                  disabled={rows.length <= 1}
                  style={{ minHeight: 44, justifyContent: 'center', opacity: rows.length <= 1 ? 0.4 : 1 }}
                >
                  <Text style={{ color: tokens.danger, fontWeight: '700' }}>Remove option</Text>
                </Pressable>
              </View>
            ))}
            <Pressable
              onPress={() => {
                hapticTap()
                setDraft((d) => ({
                  ...d,
                  [lid]: [...(d[lid] || []), newPriceRow(li, (d[lid] || []).length)],
                }))
              }}
              style={{ minHeight: 44, justifyContent: 'center' }}
            >
              <Text style={{ color: tokens.primary, fontWeight: '700' }}>Add price option</Text>
            </Pressable>
          </Card>
        )
      })}

      {error ? <Text style={{ color: tokens.danger }}>{error}</Text> : null}
      {lines.length > 0 ? (
        <PrimaryButton label="Save pricing" onPress={() => save.mutate()} loading={save.isPending} />
      ) : null}
      <ConflictModal
        visible={Boolean(conflict)}
        detail={conflict}
        onOverwrite={() => {
          setConflict('')
          save.mutate()
        }}
        onDiscard={() => {
          setConflict('')
          void q.refetch()
        }}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  kicker: { fontSize: 10, fontWeight: '700', letterSpacing: 1.6 },
  hero: { fontSize: 24, fontWeight: '800', letterSpacing: -0.4, marginBottom: 4 },
  option: {
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    marginTop: 8,
  },
  optNo: { fontSize: 12, fontWeight: '800' },
})
