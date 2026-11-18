import React, { useMemo, useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { createClient, listClients } from '../../src/api/crm'
import { apiErrorMessage } from '../../src/api/errors'
import { asArray } from '../../src/utils/safe'
import { useTheme } from '../../src/theme/ThemeProvider'
import { RecordCard } from '../../src/components/RecordCard'
import { EmptyState } from '../../src/components/EmptyState'
import { ErrorRetry } from '../../src/components/ErrorRetry'
import { SkeletonCard } from '../../src/components/SkeletonCard'
import { BottomSheet } from '../../src/components/BottomSheet'
import { Fab, FormInput, FormLabel, PrimaryButton, SecondaryButton } from '../../src/components/FormControls'
import { hapticSave } from '../../src/ui/haptics'

const emptyForm = () => ({
  clientName: '',
  contactPersonName: '',
  email: '',
  phone: '',
  city: '',
  country: '',
  notes: '',
})

export default function ClientsScreen() {
  const { tokens } = useTheme()
  const router = useRouter()
  const qc = useQueryClient()
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState(0)
  const [form, setForm] = useState(emptyForm)
  const [formError, setFormError] = useState('')

  const q = useQuery({ queryKey: ['clients'], queryFn: () => listClients() })
  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return asArray<Record<string, any>>(q.data).filter((c) => {
      if (!needle) return true
      const hay = `${c.clientName || ''} ${c.companyName || ''} ${c.email || ''} ${c.phone || ''} ${c.contactPersonName || ''}`.toLowerCase()
      return hay.includes(needle)
    })
  }, [q.data, search])

  const create = useMutation({
    mutationFn: () =>
      createClient({
        clientName: form.clientName.trim(),
        companyName: form.clientName.trim(),
        contactPersonName: form.contactPersonName.trim() || undefined,
        email: form.email.trim(),
        phone: form.phone.trim(),
        city: form.city.trim() || undefined,
        country: form.country.trim() || undefined,
        notes: form.notes.trim() || undefined,
        status: 'Active',
      }),
    onSuccess: async () => {
      hapticSave()
      setOpen(false)
      setStep(0)
      setForm(emptyForm())
      await qc.invalidateQueries({ queryKey: ['clients'] })
    },
    onError: (e) => setFormError(apiErrorMessage(e, 'Could not create client')),
  })

  const onSave = () => {
    setFormError('')
    if (!form.clientName.trim()) return setFormError('Client name is required')
    if (!form.email.trim()) return setFormError('Email is required')
    if (!form.phone.trim()) return setFormError('Phone is required')
    create.mutate()
  }

  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      <ScrollView
        contentContainerStyle={styles.pad}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
        keyboardShouldPersistTaps="handled"
      >
        <FormInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search clients"
          accessibilityLabel="Search clients"
        />
        {q.isLoading ? (
          <>
            <SkeletonCard height={140} />
            <SkeletonCard height={140} />
          </>
        ) : null}
        {q.isError ? (
          <ErrorRetry message={apiErrorMessage(q.error)} onRetry={() => void q.refetch()} />
        ) : null}
        {!q.isLoading && rows.length === 0 ? (
          <EmptyState title="No clients" message="Create a client with the + button." icon="building" />
        ) : null}
        {rows.map((c, i) => (
          <View key={String(c.id || i)} style={{ marginTop: 12 }}>
            <RecordCard
              index={i}
              icon="building"
              title={String(c.clientName || c.companyName || 'Client')}
              fields={[
                { label: 'Contact', value: String(c.contactPersonName || '—') },
                { label: 'Email', value: String(c.email || '—') },
                { label: 'Phone', value: String(c.phone || '—') },
              ]}
              onPress={() => router.push(`/client/${encodeURIComponent(String(c.id))}`)}
            />
          </View>
        ))}
      </ScrollView>
      <Fab
        label="New client"
        onPress={() => {
          setStep(0)
          setOpen(true)
        }}
      />
      <BottomSheet
        visible={open}
        title={step === 0 ? 'New client' : 'Address'}
        onClose={() => setOpen(false)}
        footer={
          step === 0 ? (
            <PrimaryButton label="Next" onPress={() => setStep(1)} />
          ) : (
            <>
              <SecondaryButton label="Back" onPress={() => setStep(0)} />
              <PrimaryButton label="Save client" onPress={onSave} loading={create.isPending} />
            </>
          )
        }
      >
        {step === 0 ? (
          <>
            <FormLabel>COMPANY</FormLabel>
            <FormInput
              value={form.clientName}
              onChangeText={(clientName) => setForm((f) => ({ ...f, clientName }))}
              placeholder="Company name"
            />
            <FormLabel>CONTACT</FormLabel>
            <FormInput
              value={form.contactPersonName}
              onChangeText={(contactPersonName) => setForm((f) => ({ ...f, contactPersonName }))}
              placeholder="Contact person"
            />
            <FormLabel>EMAIL</FormLabel>
            <FormInput
              value={form.email}
              onChangeText={(email) => setForm((f) => ({ ...f, email }))}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="ops@client.com"
            />
            <FormLabel>PHONE</FormLabel>
            <FormInput
              value={form.phone}
              onChangeText={(phone) => setForm((f) => ({ ...f, phone }))}
              keyboardType="phone-pad"
              placeholder="+91…"
            />
          </>
        ) : (
          <>
            <FormLabel>CITY</FormLabel>
            <FormInput value={form.city} onChangeText={(city) => setForm((f) => ({ ...f, city }))} />
            <FormLabel>COUNTRY</FormLabel>
            <FormInput
              value={form.country}
              onChangeText={(country) => setForm((f) => ({ ...f, country }))}
            />
            <FormLabel>NOTES</FormLabel>
            <FormInput
              value={form.notes}
              onChangeText={(notes) => setForm((f) => ({ ...f, notes }))}
              multiline
            />
          </>
        )}
        {formError ? <Text style={{ color: tokens.danger, marginTop: 8 }}>{formError}</Text> : null}
      </BottomSheet>
    </View>
  )
}

const styles = StyleSheet.create({
  pad: { padding: 16, paddingBottom: 96 },
})
