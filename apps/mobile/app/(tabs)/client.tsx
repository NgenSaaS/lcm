import React, { useState } from 'react'
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ActiveShipment,
  QuoteRequest,
  cancelQuote,
  fetchActiveShipments,
  fetchClientQuotes,
  requestQuote,
  updateClientProfile,
} from '../../src/api/clientPortal'
import { BottomSheet } from '../../src/components/BottomSheet'
import { EmptyState } from '../../src/components/EmptyState'
import { ErrorRetry } from '../../src/components/ErrorRetry'
import { Fab, FormInput, FormLabel, PrimaryButton } from '../../src/components/FormControls'
import { RecordCard } from '../../src/components/RecordCard'
import { SectionHeader } from '../../src/components/SectionHeader'
import { SkeletonCard } from '../../src/components/SkeletonCard'
import { SwipeableRecordCard } from '../../src/components/SwipeableRecordCard'
import { useAuth } from '../../src/auth/AuthContext'
import { useTheme } from '../../src/theme/ThemeProvider'
import { asArray } from '../../src/utils/safe'

export default function ClientPortalScreen() {
  const { tokens } = useTheme()
  const { user } = useAuth()
  const qc = useQueryClient()
  const [quoteSheet, setQuoteSheet] = useState(false)
  const [profileSheet, setProfileSheet] = useState(false)
  const [form, setForm] = useState({
    origin: '',
    destination: '',
    weightKg: '',
    volumeCbm: '',
  })
  const [profile, setProfile] = useState({
    name: user?.name || '',
    phone: '',
    deliveryAddress: '',
    notifyPush: true,
    notifyEmail: true,
  })

  const shipQ = useQuery({ queryKey: ['client-shipments'], queryFn: fetchActiveShipments })
  const quotesQ = useQuery({ queryKey: ['client-quotes'], queryFn: fetchClientQuotes })

  const requestMut = useMutation({
    mutationFn: requestQuote,
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: ['client-quotes'] })
      const prev = qc.getQueryData<QuoteRequest[]>(['client-quotes'])
      const optimistic: QuoteRequest = {
        id: `opt_${Date.now()}`,
        origin: input.origin,
        destination: input.destination,
        weightKg: input.weightKg ?? null,
        volumeCbm: input.volumeCbm ?? null,
        status: 'Pending',
        createdAt: new Date().toISOString(),
      }
      qc.setQueryData(['client-quotes'], (old: QuoteRequest[] | undefined) => [
        optimistic,
        ...(old || []),
      ])
      return { prev }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(['client-quotes'], ctx.prev)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['client-quotes'] }),
  })

  const cancelMut = useMutation({
    mutationFn: ({ id, updatedAt }: { id: string; updatedAt?: string | null }) =>
      cancelQuote(id, updatedAt),
    onMutate: async ({ id }) => {
      await qc.cancelQueries({ queryKey: ['client-quotes'] })
      const prev = qc.getQueryData<QuoteRequest[]>(['client-quotes'])
      qc.setQueryData(['client-quotes'], (old: QuoteRequest[] | undefined) =>
        (old || []).filter((q) => q.id !== id),
      )
      return { prev }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(['client-quotes'], ctx.prev)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['client-quotes'] }),
  })

  const profileMut = useMutation({
    mutationFn: updateClientProfile,
    onSuccess: () => setProfileSheet(false),
  })

  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      <ScrollView
        contentContainerStyle={styles.pad}
        refreshControl={
          <RefreshControl
            refreshing={shipQ.isRefetching || quotesQ.isRefetching}
            onRefresh={() => {
              void shipQ.refetch()
              void quotesQ.refetch()
            }}
          />
        }
      >
        <SectionHeader
          title="Active shipments"
          subtitle="Cargo location and milestone progress"
        />
        {shipQ.isLoading ? <SkeletonCard /> : null}
        {shipQ.isError ? (
          <ErrorRetry message="Could not load shipments" onRetry={() => void shipQ.refetch()} />
        ) : null}
        {(shipQ.data || []).map((s, i) => (
          <ShipmentCard key={s.id} shipment={s} index={i} />
        ))}
        {!shipQ.isLoading && !(shipQ.data || []).length ? (
          <EmptyState title="No active cargo" message="Booked movements appear here" />
        ) : null}

        <SectionHeader title="Quote inquiries" subtitle="Cancel before pricing starts work" />
        {(quotesQ.data || []).map((q, i) => (
          <View key={q.id} style={{ marginBottom: 10 }}>
            <SwipeableRecordCard
              index={i}
              icon="envelope"
              title={`${q.origin} → ${q.destination}`}
              fields={[
                {
                  label: 'SPECS',
                  value: `${q.weightKg != null ? `${q.weightKg} kg` : '—'} · ${
                    q.volumeCbm != null ? `${q.volumeCbm} cbm` : '—'
                  }`,
                },
                { label: 'STATUS', value: q.status },
                { label: 'REQUESTED', value: q.createdAt || '—' },
              ]}
              onDelete={() =>
                Alert.alert('Cancel quote?', `${q.origin} → ${q.destination}`, [
                  { text: 'Keep', style: 'cancel' },
                  {
                    text: 'Cancel inquiry',
                    style: 'destructive',
                    onPress: () => cancelMut.mutate({ id: q.id, updatedAt: q.updatedAt }),
                  },
                ])
              }
            />
          </View>
        ))}

        <Pressable
          onPress={() => setProfileSheet(true)}
          style={styles.profileLink}
          accessibilityRole="button"
        >
          <Text style={{ color: tokens.primary, fontWeight: '700', fontSize: 14 }}>
            Update profile & notifications
          </Text>
        </Pressable>
      </ScrollView>

      <Fab label="+ Quote request" onPress={() => setQuoteSheet(true)} />

      <BottomSheet
        visible={quoteSheet}
        title="Request freight quote"
        onClose={() => setQuoteSheet(false)}
        footer={
          <PrimaryButton
            label="Submit request"
            loading={requestMut.isPending}
            onPress={() => {
              const payload = {
                origin: form.origin.trim(),
                destination: form.destination.trim(),
                weightKg: form.weightKg ? Number(form.weightKg) : null,
                volumeCbm: form.volumeCbm ? Number(form.volumeCbm) : null,
              }
              if (!payload.origin || !payload.destination) {
                Alert.alert('Required', 'Origin and destination are required')
                return
              }
              requestMut.mutate(payload, {
                onSuccess: () => {
                  setQuoteSheet(false)
                  setForm({ origin: '', destination: '', weightKg: '', volumeCbm: '' })
                },
              })
            }}
          />
        }
      >
        <FormLabel>ORIGIN</FormLabel>
        <FormInput
          value={form.origin}
          onChangeText={(origin) => setForm((f) => ({ ...f, origin }))}
          placeholder="CNSHA"
        />
        <FormLabel>DESTINATION</FormLabel>
        <FormInput
          value={form.destination}
          onChangeText={(destination) => setForm((f) => ({ ...f, destination }))}
          placeholder="USLAX"
        />
        <FormLabel>WEIGHT (KG)</FormLabel>
        <FormInput
          value={form.weightKg}
          onChangeText={(weightKg) => setForm((f) => ({ ...f, weightKg }))}
          keyboardType="decimal-pad"
        />
        <FormLabel>VOLUME (CBM)</FormLabel>
        <FormInput
          value={form.volumeCbm}
          onChangeText={(volumeCbm) => setForm((f) => ({ ...f, volumeCbm }))}
          keyboardType="decimal-pad"
        />
      </BottomSheet>

      <BottomSheet
        visible={profileSheet}
        title="Profile & notifications"
        onClose={() => setProfileSheet(false)}
        footer={
          <PrimaryButton
            label="Save profile"
            loading={profileMut.isPending}
            onPress={() => profileMut.mutate(profile)}
          />
        }
      >
        <FormLabel>NAME</FormLabel>
        <FormInput
          value={profile.name}
          onChangeText={(name) => setProfile((p) => ({ ...p, name }))}
        />
        <FormLabel>PHONE</FormLabel>
        <FormInput
          value={profile.phone}
          onChangeText={(phone) => setProfile((p) => ({ ...p, phone }))}
          keyboardType="phone-pad"
        />
        <FormLabel>DELIVERY ADDRESS</FormLabel>
        <FormInput
          value={profile.deliveryAddress}
          onChangeText={(deliveryAddress) => setProfile((p) => ({ ...p, deliveryAddress }))}
        />
        <View style={styles.switchRow}>
          <Text style={{ color: tokens.text, fontWeight: '600' }}>Push notifications</Text>
          <Switch
            value={profile.notifyPush}
            onValueChange={(notifyPush) => setProfile((p) => ({ ...p, notifyPush }))}
          />
        </View>
        <View style={styles.switchRow}>
          <Text style={{ color: tokens.text, fontWeight: '600' }}>Email notifications</Text>
          <Switch
            value={profile.notifyEmail}
            onValueChange={(notifyEmail) => setProfile((p) => ({ ...p, notifyEmail }))}
          />
        </View>
      </BottomSheet>
    </View>
  )
}

function ShipmentCard({ shipment, index }: { shipment: ActiveShipment; index: number }) {
  const { tokens } = useTheme()
  const milestones = asArray<{ label: string; done: boolean; at?: string | null }>(
    shipment.milestones,
  )
  return (
    <View style={{ marginBottom: 12 }}>
      <RecordCard
        index={index}
        icon="ship"
        title={shipment.trackingId}
        fields={[
          { label: 'LOCATION', value: shipment.location },
          { label: 'STATUS', value: shipment.status },
        ]}
        readOnly
        footer={
          <View style={{ flex: 1, gap: 6 }}>
            {milestones.map((m) => (
              <View key={m.label} style={styles.milestone}>
                <View
                  style={[
                    styles.dot,
                    {
                      backgroundColor: m.done ? tokens.success : tokens.border,
                    },
                  ]}
                />
                <Text
                  style={{
                    color: m.done ? tokens.text : tokens.textMuted,
                    fontWeight: m.done ? '700' : '500',
                    fontSize: 13,
                  }}
                >
                  {m.label}
                </Text>
              </View>
            ))}
          </View>
        }
      />
    </View>
  )
}

const styles = StyleSheet.create({
  pad: { padding: 16, paddingBottom: 100 },
  profileLink: { marginTop: 20, minHeight: 44, justifyContent: 'center' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    marginTop: 12,
  },
  milestone: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
})
