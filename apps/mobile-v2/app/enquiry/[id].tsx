import React, { useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchEnquiry, listClients, listUsers, pricingUsers, updateEnquiry } from '../../src/api/crm'
import { apiErrorMessage } from '../../src/api/errors'
import { isConflictError } from '../../src/api/client'
import {
  STATUS_OPTIONS,
  SteppedEnquiryDraft,
  buildSteppedEnquiryPayload,
  clientLabel,
  draftFromEnquiry,
  emptySteppedDraft,
  enquiryDisplayId,
  enquiryHasPrices,
  laneLabel,
  serviceLabel,
  targetBudgetValue,
} from '../../src/domain/enquiry'
import { asArray } from '../../src/utils/safe'
import { formatMoney } from '../../src/utils/format'
import { useTheme } from '../../src/theme/ThemeProvider'
import { Card } from '../../src/components/Card'
import { FieldRow } from '../../src/components/FieldRow'
import { ErrorRetry } from '../../src/components/ErrorRetry'
import { Screen } from '../../src/components/Screen'
import { PrimaryButton, SecondaryButton } from '../../src/components/FormControls'
import { BottomSheet } from '../../src/components/BottomSheet'
import { EnquiryWizard } from '../../src/components/EnquiryWizard'
import { ConflictModal } from '../../src/components/ConflictModal'
import { hapticSave, hapticTap } from '../../src/ui/haptics'

export default function EnquiryDetail() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { tokens } = useTheme()
  const router = useRouter()
  const qc = useQueryClient()
  const [status, setStatus] = useState<string | null>(null)
  const [assignees, setAssignees] = useState<string[] | null>(null)
  const [error, setError] = useState('')
  const [edit, setEdit] = useState(false)
  const [step, setStep] = useState(0)
  const [draft, setDraft] = useState<SteppedEnquiryDraft>(emptySteppedDraft())
  const [conflict, setConflict] = useState('')

  const q = useQuery({
    queryKey: ['enquiry', id],
    queryFn: () => fetchEnquiry(String(id)),
    enabled: Boolean(id),
  })
  const usersQ = useQuery({ queryKey: ['users', 'app'], queryFn: () => listUsers('app') })
  const clients = useQuery({ queryKey: ['clients'], queryFn: () => listClients() })

  const enquiry = q.data
  const currentStatus = status ?? String(enquiry?.status || 'New')
  const currentAssignees =
    assignees ?? asArray<string>(enquiry?.assignedPricingUserIds).map(String)
  const pricers = useMemo(() => pricingUsers(asArray(usersQ.data)), [usersQ.data])

  const save = useMutation({
    mutationFn: (payload: Record<string, unknown>) => updateEnquiry(String(id), payload),
    onSuccess: async () => {
      hapticSave()
      setError('')
      setConflict('')
      setEdit(false)
      await qc.invalidateQueries({ queryKey: ['enquiry', id] })
      await qc.invalidateQueries({ queryKey: ['enquiries'] })
    },
    onError: (e) => {
      if (isConflictError(e)) setConflict(e.detail || '')
      else setError(apiErrorMessage(e, 'Could not save enquiry'))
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
        {clientLabel(enquiry)}
      </Text>
      <Card>
        <FieldRow label="Client" value={clientLabel(enquiry)} />
        <FieldRow label="Lane" value={laneLabel(enquiry)} />
        <FieldRow label="Service" value={serviceLabel(enquiry)} />
        <FieldRow label="Target budget" value={formatMoney(targetBudgetValue(enquiry))} />
        <FieldRow label="Commodity" value={enquiry.commodityDescription || enquiry.description} />
        <FieldRow label="Notes" value={enquiry.internalNotes || enquiry.notes} />
      </Card>

      <Text style={[styles.section, { color: tokens.text, fontFamily: tokens.fontSansBold }]}>
        Advance status
      </Text>
      <View style={styles.wrap}>
        {STATUS_OPTIONS.map((s) => {
          const on = currentStatus === s
          return (
            <Pressable
              key={s}
              onPress={() => {
                hapticTap()
                setStatus(s)
              }}
              style={[
                styles.chip,
                {
                  borderColor: on ? tokens.primary : tokens.border,
                  backgroundColor: on ? tokens.primarySoft : tokens.surface,
                },
              ]}
            >
              <Text style={{ color: on ? tokens.primary : tokens.textMuted, fontWeight: '700' }}>{s}</Text>
            </Pressable>
          )
        })}
      </View>

      <Text style={[styles.section, { color: tokens.text, fontFamily: tokens.fontSansBold }]}>
        Assign pricing user
      </Text>
      {pricers.length === 0 ? (
        <Text style={{ color: tokens.textMuted }}>No pricing users found.</Text>
      ) : (
        <View style={styles.wrap}>
          {pricers.map((u) => {
            const uid = String(u.id)
            const on = currentAssignees.includes(uid)
            return (
              <Pressable
                key={uid}
                onPress={() => {
                  hapticTap()
                  setAssignees((prev) => {
                    const base = prev ?? currentAssignees
                    return on ? base.filter((x) => x !== uid) : [...base, uid]
                  })
                }}
                style={[
                  styles.chip,
                  {
                    borderColor: on ? tokens.primary : tokens.border,
                    backgroundColor: on ? tokens.primarySoft : tokens.surface,
                  },
                ]}
              >
                <Text style={{ color: on ? tokens.primary : tokens.textMuted, fontWeight: '700' }}>
                  {u.name || u.email || uid}
                </Text>
              </Pressable>
            )
          })}
        </View>
      )}
      {error ? <Text style={{ color: tokens.danger }}>{error}</Text> : null}
      <PrimaryButton
        label="Save changes"
        onPress={() =>
          save.mutate({ status: currentStatus, assignedPricingUserIds: currentAssignees })
        }
        loading={save.isPending}
      />
      <View style={{ height: 8 }} />
      <SecondaryButton
        label="Edit lane & cargo"
        onPress={() => {
          setDraft(draftFromEnquiry(enquiry))
          setStep(0)
          setEdit(true)
        }}
      />
      {enquiryHasPrices(enquiry) ? (
        <View style={{ marginTop: 8 }}>
          <PrimaryButton
            label="Create quote"
            onPress={() =>
              router.push(`/quote/new?enquiryId=${encodeURIComponent(String(enquiry.id))}`)
            }
          />
        </View>
      ) : null}

      <BottomSheet visible={edit} title="Edit enquiry" onClose={() => setEdit(false)}>
        <EnquiryWizard
          draft={draft}
          setDraft={setDraft}
          clients={asArray(clients.data)}
          pricers={pricers}
          formError={error}
          step={step}
          setStep={setStep}
          onSubmit={() => save.mutate(buildSteppedEnquiryPayload(draft, currentStatus))}
          submitting={save.isPending}
          submitLabel="Save enquiry"
        />
      </BottomSheet>

      <ConflictModal
        visible={Boolean(conflict)}
        detail={conflict}
        onOverwrite={() => {
          setConflict('')
          save.mutate({ status: currentStatus, assignedPricingUserIds: currentAssignees })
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
  hero: { fontSize: 24, fontWeight: '800', letterSpacing: -0.4, marginBottom: 8 },
  section: { fontSize: 16, fontWeight: '700', marginTop: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  chip: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 40,
    justifyContent: 'center',
  },
})
