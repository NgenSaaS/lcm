import React, { useState } from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { deleteClient, fetchClient, updateClient } from '../../src/api/crm'
import { apiErrorMessage } from '../../src/api/errors'
import { useTheme } from '../../src/theme/ThemeProvider'
import { Card } from '../../src/components/Card'
import { FieldRow } from '../../src/components/FieldRow'
import { ErrorRetry } from '../../src/components/ErrorRetry'
import { Screen } from '../../src/components/Screen'
import { BottomSheet } from '../../src/components/BottomSheet'
import {
  DangerButton,
  FormInput,
  FormLabel,
  PrimaryButton,
  SecondaryButton,
} from '../../src/components/FormControls'
import { hapticSave } from '../../src/ui/haptics'

export default function ClientDetail() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { tokens } = useTheme()
  const router = useRouter()
  const qc = useQueryClient()
  const [edit, setEdit] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const [form, setForm] = useState({
    clientName: '',
    contactPersonName: '',
    email: '',
    phone: '',
    city: '',
    country: '',
    notes: '',
  })
  const [formError, setFormError] = useState('')

  const q = useQuery({
    queryKey: ['client', id],
    queryFn: () => fetchClient(String(id)),
    enabled: Boolean(id),
  })

  const save = useMutation({
    mutationFn: () =>
      updateClient(String(id), {
        clientName: form.clientName.trim(),
        companyName: form.clientName.trim(),
        contactPersonName: form.contactPersonName.trim() || undefined,
        email: form.email.trim(),
        phone: form.phone.trim(),
        city: form.city.trim() || undefined,
        country: form.country.trim() || undefined,
        notes: form.notes.trim() || undefined,
      }),
    onSuccess: async () => {
      hapticSave()
      setEdit(false)
      await qc.invalidateQueries({ queryKey: ['client', id] })
      await qc.invalidateQueries({ queryKey: ['clients'] })
    },
    onError: (e) => setFormError(apiErrorMessage(e, 'Could not update client')),
  })

  const remove = useMutation({
    mutationFn: () => deleteClient(String(id)),
    onSuccess: async () => {
      hapticSave()
      await qc.invalidateQueries({ queryKey: ['clients'] })
      router.back()
    },
    onError: (e) => setFormError(apiErrorMessage(e, 'Could not delete client')),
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
  const c = q.data || {}

  const openEdit = () => {
    setFormError('')
    setForm({
      clientName: String(c.clientName || c.companyName || ''),
      contactPersonName: String(c.contactPersonName || ''),
      email: String(c.email || ''),
      phone: String(c.phone || ''),
      city: String(c.city || ''),
      country: String(c.country || ''),
      notes: String(c.notes || ''),
    })
    setEdit(true)
  }

  return (
    <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Text style={[styles.hero, { color: tokens.text, fontFamily: tokens.fontSansBold }]}>
        {c.clientName || c.companyName || 'Client'}
      </Text>
      <Card>
        <FieldRow label="Company" value={c.clientName || c.companyName} />
        <FieldRow label="Contact" value={c.contactPersonName} />
        <FieldRow label="Email" value={c.email} />
        <FieldRow label="Phone" value={c.phone} />
        <FieldRow label="City" value={c.city} />
        <FieldRow label="Country" value={c.country} />
        <FieldRow label="Status" value={c.status} />
        <FieldRow label="Notes" value={c.notes} />
      </Card>
      <PrimaryButton label="Edit client" onPress={openEdit} />
      <View style={{ height: 8 }} />
      <DangerButton label="Delete client" onPress={() => setConfirmDel(true)} />

      <BottomSheet visible={edit} title="Edit client" onClose={() => setEdit(false)}>
        <FormLabel>COMPANY</FormLabel>
        <FormInput
          value={form.clientName}
          onChangeText={(clientName) => setForm((f) => ({ ...f, clientName }))}
        />
        <FormLabel>CONTACT</FormLabel>
        <FormInput
          value={form.contactPersonName}
          onChangeText={(contactPersonName) => setForm((f) => ({ ...f, contactPersonName }))}
        />
        <FormLabel>EMAIL</FormLabel>
        <FormInput
          value={form.email}
          onChangeText={(email) => setForm((f) => ({ ...f, email }))}
          autoCapitalize="none"
          keyboardType="email-address"
        />
        <FormLabel>PHONE</FormLabel>
        <FormInput
          value={form.phone}
          onChangeText={(phone) => setForm((f) => ({ ...f, phone }))}
          keyboardType="phone-pad"
        />
        <FormLabel>CITY</FormLabel>
        <FormInput value={form.city} onChangeText={(city) => setForm((f) => ({ ...f, city }))} />
        <FormLabel>COUNTRY</FormLabel>
        <FormInput value={form.country} onChangeText={(country) => setForm((f) => ({ ...f, country }))} />
        <FormLabel>NOTES</FormLabel>
        <FormInput value={form.notes} onChangeText={(notes) => setForm((f) => ({ ...f, notes }))} multiline />
        {formError ? <Text style={{ color: tokens.danger, marginTop: 8 }}>{formError}</Text> : null}
        <View style={{ marginTop: 16 }}>
          <PrimaryButton label="Save" onPress={() => save.mutate()} loading={save.isPending} />
        </View>
      </BottomSheet>

      <BottomSheet visible={confirmDel} title="Delete client?" onClose={() => setConfirmDel(false)}>
        <Text style={{ color: tokens.textMuted, marginBottom: 16 }}>
          This cannot be undone from the field app.
        </Text>
        {formError ? <Text style={{ color: tokens.danger, marginBottom: 8 }}>{formError}</Text> : null}
        <DangerButton label="Delete" onPress={() => remove.mutate()} loading={remove.isPending} />
        <View style={{ height: 8 }} />
        <SecondaryButton label="Cancel" onPress={() => setConfirmDel(false)} />
      </BottomSheet>
    </Screen>
  )
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  hero: { fontSize: 24, fontWeight: '800', letterSpacing: -0.4, marginBottom: 8 },
})
