import React, { useMemo, useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { createEnquiry, listClients, listEnquiries, listUsers, pricingUsers } from '../../src/api/crm'
import { apiErrorMessage } from '../../src/api/errors'
import {
  STATUS_OPTIONS,
  SteppedEnquiryDraft,
  buildSteppedEnquiryPayload,
  clientLabel,
  emptySteppedDraft,
  enquiryDisplayId,
  laneLabel,
  serviceLabel,
  targetBudgetValue,
} from '../../src/domain/enquiry'
import { asArray } from '../../src/utils/safe'
import { formatMoney } from '../../src/utils/format'
import { useTheme } from '../../src/theme/ThemeProvider'
import { RecordCard } from '../../src/components/RecordCard'
import { ChipRow } from '../../src/components/ChipRow'
import { EmptyState } from '../../src/components/EmptyState'
import { ErrorRetry } from '../../src/components/ErrorRetry'
import { SkeletonCard } from '../../src/components/SkeletonCard'
import { BottomSheet } from '../../src/components/BottomSheet'
import { Fab } from '../../src/components/FormControls'
import { EnquiryWizard } from '../../src/components/EnquiryWizard'
import { hapticSave } from '../../src/ui/haptics'

export default function EnquiriesScreen() {
  const { tokens } = useTheme()
  const router = useRouter()
  const qc = useQueryClient()
  const [status, setStatus] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState(0)
  const [draft, setDraft] = useState<SteppedEnquiryDraft>(emptySteppedDraft())
  const [formError, setFormError] = useState('')

  const enq = useQuery({ queryKey: ['enquiries'], queryFn: () => listEnquiries() })
  const clients = useQuery({ queryKey: ['clients'], queryFn: () => listClients() })
  const users = useQuery({ queryKey: ['users', 'app'], queryFn: () => listUsers('app') })
  const pricers = useMemo(() => pricingUsers(asArray(users.data)), [users.data])

  const rows = useMemo(() => {
    return asArray<Record<string, any>>(enq.data).filter((e) =>
      status ? String(e.status) === status : true,
    )
  }, [enq.data, status])

  const create = useMutation({
    mutationFn: () => createEnquiry(buildSteppedEnquiryPayload(draft)),
    onSuccess: async () => {
      hapticSave()
      setOpen(false)
      setStep(0)
      setDraft(emptySteppedDraft())
      await qc.invalidateQueries({ queryKey: ['enquiries'] })
    },
    onError: (e) => setFormError(apiErrorMessage(e, 'Could not create enquiry')),
  })

  const onSave = () => {
    setFormError('')
    if (!draft.clientId) return setFormError('Pick a client')
    create.mutate()
  }

  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      <ScrollView
        contentContainerStyle={styles.pad}
        refreshControl={<RefreshControl refreshing={enq.isRefetching} onRefresh={() => void enq.refetch()} />}
        keyboardShouldPersistTaps="handled"
      >
        <ChipRow options={STATUS_OPTIONS} value={status} onChange={setStatus} />
        {enq.isLoading ? (
          <>
            <SkeletonCard height={160} />
            <SkeletonCard height={160} />
          </>
        ) : null}
        {enq.isError ? (
          <ErrorRetry message={apiErrorMessage(enq.error)} onRetry={() => void enq.refetch()} />
        ) : null}
        {!enq.isLoading && rows.length === 0 ? (
          <EmptyState title="No enquiries" message="Create an enquiry with the + button." />
        ) : null}
        {rows.map((e, i) => (
          <View key={String(e.id || i)} style={{ marginTop: 12 }}>
            <RecordCard
              index={i}
              icon="briefcase"
              badge={enquiryDisplayId(e)}
              title={clientLabel(e)}
              fields={[
                { label: 'Lane', value: laneLabel(e) },
                { label: 'Service', value: serviceLabel(e) },
                { label: 'Target budget', value: formatMoney(targetBudgetValue(e)) },
                { label: 'Status', value: String(e.status || 'New') },
              ]}
              onPress={() => router.push(`/enquiry/${encodeURIComponent(String(e.id))}`)}
            />
          </View>
        ))}
      </ScrollView>
      <Fab
        label="New enquiry"
        onPress={() => {
          setStep(0)
          setDraft(emptySteppedDraft())
          setOpen(true)
        }}
      />
      <BottomSheet visible={open} title="New enquiry" onClose={() => setOpen(false)}>
        <EnquiryWizard
          draft={draft}
          setDraft={setDraft}
          clients={asArray(clients.data)}
          pricers={pricers}
          formError={formError}
          step={step}
          setStep={setStep}
          onSubmit={onSave}
          submitting={create.isPending}
          submitLabel="Save enquiry"
        />
      </BottomSheet>
    </View>
  )
}

const styles = StyleSheet.create({
  pad: { padding: 16, paddingBottom: 96 },
})
