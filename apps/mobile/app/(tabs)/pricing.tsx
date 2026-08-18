import React, { useState } from 'react'
import {
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Tariff,
  createTariff,
  deleteTariff,
  fetchPendingQuotes,
  fetchTariffs,
  updateTariff,
} from '../../src/api/pricing'
import { isConflictError, apiPath } from '../../src/api/client'
import { BottomSheet } from '../../src/components/BottomSheet'
import { ConflictModal } from '../../src/components/ConflictModal'
import { EmptyState } from '../../src/components/EmptyState'
import { ErrorRetry } from '../../src/components/ErrorRetry'
import { Fab, FormInput, FormLabel, PrimaryButton } from '../../src/components/FormControls'
import { SectionHeader } from '../../src/components/SectionHeader'
import { SkeletonCard } from '../../src/components/SkeletonCard'
import { SwipeableRecordCard } from '../../src/components/SwipeableRecordCard'
import { useTheme } from '../../src/theme/ThemeProvider'
import { formatMoney } from '../../src/utils/format'
import { StagedMutation, resolveConflict } from '../../src/offline/mutationQueue'

const emptyForm = {
  originPort: '',
  destinationPort: '',
  carrier: '',
  equipmentType: '40HC',
  validUntil: '',
  baseRate: '',
  fuelSurcharge: '',
  handlingFee: '',
  markupPercent: '',
}

export default function PricingScreen() {
  const { tokens } = useTheme()
  const qc = useQueryClient()
  const [sheet, setSheet] = useState<'create' | 'edit' | null>(null)
  const [editing, setEditing] = useState<Tariff | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [conflict, setConflict] = useState<StagedMutation | null>(null)

  const tariffsQ = useQuery({ queryKey: ['pricing-tariffs'], queryFn: fetchTariffs })
  const pendingQ = useQuery({ queryKey: ['pricing-pending'], queryFn: fetchPendingQuotes })

  const createMut = useMutation({
    mutationFn: createTariff,
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: ['pricing-tariffs'] })
      const prev = qc.getQueryData<Tariff[]>(['pricing-tariffs'])
      const optimistic: Tariff = {
        id: `opt_${Date.now()}`,
        originPort: input.originPort,
        destinationPort: input.destinationPort,
        carrier: input.carrier,
        equipmentType: input.equipmentType,
        validUntil: input.validUntil ?? null,
        baseRate: input.baseRate ?? null,
        fuelSurcharge: input.fuelSurcharge ?? null,
        handlingFee: input.handlingFee ?? null,
        markupPercent: input.markupPercent ?? null,
      }
      qc.setQueryData(['pricing-tariffs'], (old: Tariff[] | undefined) => [
        optimistic,
        ...(old || []),
      ])
      return { prev }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(['pricing-tariffs'], ctx.prev)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['pricing-tariffs'] }),
  })

  const updateMut = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Parameters<typeof updateTariff>[1] }) =>
      updateTariff(id, patch),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: ['pricing-tariffs'] })
      const prev = qc.getQueryData<Tariff[]>(['pricing-tariffs'])
      qc.setQueryData(['pricing-tariffs'], (old: Tariff[] | undefined) =>
        (old || []).map((t) => (t.id === id ? { ...t, ...patch } : t)),
      )
      return { prev }
    },
    onError: (e, vars, ctx) => {
      if (ctx?.prev) qc.setQueryData(['pricing-tariffs'], ctx.prev)
      if (isConflictError(e)) {
        setConflict({
          id: `conflict_${vars.id}`,
          method: 'PUT',
          path: apiPath(`/pricing/tariffs/${vars.id}`),
          body: { ...vars.patch, forceOverwrite: true },
          createdAt: new Date().toISOString(),
          retries: 0,
        })
      }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['pricing-tariffs'] }),
  })

  const deleteMut = useMutation({
    mutationFn: ({ id, updatedAt }: { id: string; updatedAt?: string | null }) =>
      deleteTariff(id, updatedAt),
    onMutate: async ({ id }) => {
      await qc.cancelQueries({ queryKey: ['pricing-tariffs'] })
      const prev = qc.getQueryData<Tariff[]>(['pricing-tariffs'])
      qc.setQueryData(['pricing-tariffs'], (old: Tariff[] | undefined) =>
        (old || []).filter((t) => t.id !== id),
      )
      return { prev }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(['pricing-tariffs'], ctx.prev)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['pricing-tariffs'] }),
  })

  const openCreate = () => {
    setEditing(null)
    setForm(emptyForm)
    setSheet('create')
  }

  const openEdit = (t: Tariff) => {
    setEditing(t)
    setForm({
      originPort: t.originPort,
      destinationPort: t.destinationPort,
      carrier: t.carrier,
      equipmentType: t.equipmentType,
      validUntil: t.validUntil || '',
      baseRate: t.baseRate != null ? String(t.baseRate) : '',
      fuelSurcharge: t.fuelSurcharge != null ? String(t.fuelSurcharge) : '',
      handlingFee: t.handlingFee != null ? String(t.handlingFee) : '',
      markupPercent: t.markupPercent != null ? String(t.markupPercent) : '',
    })
    setSheet('edit')
  }

  const parseForm = () => ({
    originPort: form.originPort.trim(),
    destinationPort: form.destinationPort.trim(),
    carrier: form.carrier.trim(),
    equipmentType: form.equipmentType.trim() || '40HC',
    validUntil: form.validUntil.trim() || null,
    baseRate: form.baseRate ? Number(form.baseRate) : null,
    fuelSurcharge: form.fuelSurcharge ? Number(form.fuelSurcharge) : null,
    handlingFee: form.handlingFee ? Number(form.handlingFee) : null,
    markupPercent: form.markupPercent ? Number(form.markupPercent) : null,
  })

  const onSubmit = () => {
    const payload = parseForm()
    if (!payload.originPort || !payload.destinationPort || !payload.carrier) {
      Alert.alert('Required', 'Origin, destination, and carrier are required')
      return
    }
    if (sheet === 'create') {
      createMut.mutate(payload, { onSuccess: () => setSheet(null) })
    } else if (editing) {
      updateMut.mutate(
        { id: editing.id, patch: { ...payload, updatedAt: editing.updatedAt } },
        { onSuccess: () => setSheet(null) },
      )
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      <ScrollView
        contentContainerStyle={styles.pad}
        refreshControl={
          <RefreshControl
            refreshing={tariffsQ.isRefetching || pendingQ.isRefetching}
            onRefresh={() => {
              void tariffsQ.refetch()
              void pendingQ.refetch()
            }}
          />
        }
      >
        <SectionHeader
          title="Pending quote requests"
          subtitle="Inbound client requests needing procurement feedback"
        />
        {pendingQ.isLoading ? <SkeletonCard /> : null}
        {pendingQ.isError ? (
          <ErrorRetry message="Could not load quotes" onRetry={() => void pendingQ.refetch()} />
        ) : null}
        {(pendingQ.data || []).map((q, i) => (
          <View key={q.id} style={{ marginBottom: 10 }}>
            <SwipeableRecordCard
              index={i}
              icon="envelope"
              title={q.clientName}
              fields={[
                { label: 'LANE', value: q.lane },
                { label: 'STATUS', value: q.status },
                {
                  label: 'AMOUNT',
                  value: q.amount != null ? formatMoney(q.amount) : '—',
                },
              ]}
              readOnly
              viewOnlyHint="View only · awaiting pricing response"
            />
          </View>
        ))}
        {!pendingQ.isLoading && !(pendingQ.data || []).length ? (
          <EmptyState title="No pending quotes" message="New client requests appear here" />
        ) : null}

        <SectionHeader
          title="Active tariffs"
          subtitle="Tap a lane card to adjust surcharges and markup"
        />
        {tariffsQ.isLoading ? <SkeletonCard /> : null}
        {tariffsQ.isError ? (
          <ErrorRetry message="Could not load tariffs" onRetry={() => void tariffsQ.refetch()} />
        ) : null}
        {(tariffsQ.data || []).map((t, i) => (
          <View key={t.id} style={{ marginBottom: 10 }}>
            <SwipeableRecordCard
              index={i}
              icon="tag"
              title={`${t.originPort} → ${t.destinationPort}`}
              fields={[
                { label: 'CARRIER', value: t.carrier },
                { label: 'EQUIPMENT', value: t.equipmentType },
                {
                  label: 'BASE / MARKUP',
                  value: `${t.baseRate != null ? formatMoney(t.baseRate) : '—'} · ${
                    t.markupPercent != null ? `${t.markupPercent}%` : '—'
                  }`,
                },
              ]}
              onEdit={() => openEdit(t)}
              onDelete={() =>
                Alert.alert('Delete tariff?', `${t.originPort} → ${t.destinationPort}`, [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: () => deleteMut.mutate({ id: t.id, updatedAt: t.updatedAt }),
                  },
                ])
              }
            />
          </View>
        ))}
      </ScrollView>

      <Fab label="+ Tariff" onPress={openCreate} />

      <BottomSheet
        visible={sheet != null}
        title={sheet === 'create' ? 'Create tariff' : 'Update tariff'}
        onClose={() => setSheet(null)}
        footer={
          <PrimaryButton
            label={sheet === 'create' ? 'Create' : 'Save margins'}
            loading={createMut.isPending || updateMut.isPending}
            onPress={onSubmit}
          />
        }
      >
        <FormLabel>ORIGIN PORT</FormLabel>
        <FormInput
          value={form.originPort}
          onChangeText={(originPort) => setForm((f) => ({ ...f, originPort }))}
          autoCapitalize="characters"
          placeholder="CNSHA"
        />
        <FormLabel>DESTINATION PORT</FormLabel>
        <FormInput
          value={form.destinationPort}
          onChangeText={(destinationPort) => setForm((f) => ({ ...f, destinationPort }))}
          autoCapitalize="characters"
          placeholder="USLAX"
        />
        <FormLabel>CARRIER</FormLabel>
        <FormInput
          value={form.carrier}
          onChangeText={(carrier) => setForm((f) => ({ ...f, carrier }))}
          placeholder="MSC"
        />
        <FormLabel>EQUIPMENT TYPE</FormLabel>
        <FormInput
          value={form.equipmentType}
          onChangeText={(equipmentType) => setForm((f) => ({ ...f, equipmentType }))}
          placeholder="40HC"
        />
        <FormLabel>VALID UNTIL</FormLabel>
        <FormInput
          value={form.validUntil}
          onChangeText={(validUntil) => setForm((f) => ({ ...f, validUntil }))}
          placeholder="2026-12-31"
        />
        <FormLabel>BASE RATE</FormLabel>
        <FormInput
          value={form.baseRate}
          onChangeText={(baseRate) => setForm((f) => ({ ...f, baseRate }))}
          keyboardType="decimal-pad"
        />
        <FormLabel>FUEL SURCHARGE</FormLabel>
        <FormInput
          value={form.fuelSurcharge}
          onChangeText={(fuelSurcharge) => setForm((f) => ({ ...f, fuelSurcharge }))}
          keyboardType="decimal-pad"
        />
        <FormLabel>HANDLING FEE</FormLabel>
        <FormInput
          value={form.handlingFee}
          onChangeText={(handlingFee) => setForm((f) => ({ ...f, handlingFee }))}
          keyboardType="decimal-pad"
        />
        <FormLabel>MARKUP %</FormLabel>
        <FormInput
          value={form.markupPercent}
          onChangeText={(markupPercent) => setForm((f) => ({ ...f, markupPercent }))}
          keyboardType="decimal-pad"
        />
      </BottomSheet>

      <ConflictModal
        visible={conflict != null}
        onOverwrite={() => {
          if (conflict) void resolveConflict(conflict, 'overwrite')
          setConflict(null)
        }}
        onDiscard={() => {
          if (conflict) void resolveConflict(conflict, 'discard')
          setConflict(null)
        }}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  pad: { padding: 16, paddingBottom: 100 },
})
