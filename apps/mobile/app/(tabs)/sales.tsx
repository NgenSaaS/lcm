import React, { useMemo, useState } from 'react'
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  PIPELINE_STAGES,
  SalesLead,
  createLead,
  deleteLead,
  fetchPipeline,
  updateLead,
} from '../../src/api/sales'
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

export default function SalesScreen() {
  const { tokens } = useTheme()
  const qc = useQueryClient()
  const [sheet, setSheet] = useState<'create' | 'edit' | null>(null)
  const [editing, setEditing] = useState<SalesLead | null>(null)
  const [conflict, setConflict] = useState<StagedMutation | null>(null)
  const [form, setForm] = useState({
    companyName: '',
    contactPerson: '',
    estimatedValue: '',
    closeTargetDate: '',
  })

  const q = useQuery({ queryKey: ['sales-pipeline'], queryFn: fetchPipeline })

  const createMut = useMutation({
    mutationFn: createLead,
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: ['sales-pipeline'] })
      const prev = qc.getQueryData<Record<string, SalesLead[]>>(['sales-pipeline'])
      const optimistic: SalesLead = {
        id: `opt_${Date.now()}`,
        companyName: input.companyName,
        contactPerson: input.contactPerson,
        estimatedValue: input.estimatedValue ?? null,
        closeTargetDate: input.closeTargetDate ?? null,
        stage: 'New',
      }
      qc.setQueryData(['sales-pipeline'], (old: Record<string, SalesLead[]> | undefined) => {
        const next = { ...(old || {}) }
        next.New = [optimistic, ...(next.New || [])]
        return next
      })
      return { prev }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(['sales-pipeline'], ctx.prev)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['sales-pipeline'] }),
  })

  const updateMut = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Parameters<typeof updateLead>[1] }) =>
      updateLead(id, patch),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: ['sales-pipeline'] })
      const prev = qc.getQueryData<Record<string, SalesLead[]>>(['sales-pipeline'])
      qc.setQueryData(['sales-pipeline'], (old: Record<string, SalesLead[]> | undefined) => {
        if (!old) return old
        const next: Record<string, SalesLead[]> = {}
        for (const [stage, leads] of Object.entries(old)) {
          next[stage] = leads
            .filter((l) => l.id !== id)
            .map((l) => l)
        }
        const found = Object.values(old)
          .flat()
          .find((l) => l.id === id)
        if (found) {
          const updated = {
            ...found,
            ...patch,
            stage: patch.stage || found.stage,
            companyName: patch.companyName ?? found.companyName,
            contactPerson: patch.contactPerson ?? found.contactPerson,
            estimatedValue:
              patch.estimatedValue !== undefined ? patch.estimatedValue : found.estimatedValue,
            closeTargetDate:
              patch.closeTargetDate !== undefined ? patch.closeTargetDate : found.closeTargetDate,
          }
          const stage = String(updated.stage)
          next[stage] = [updated, ...(next[stage] || [])]
        }
        return next
      })
      return { prev }
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(['sales-pipeline'], ctx.prev)
      if (isConflictError(e)) {
        setConflict({
          id: `conflict_${_v.id}`,
          method: 'PUT',
          path: apiPath(`/enquiries/${_v.id}`),
          body: { ..._v.patch, forceOverwrite: true },
          createdAt: new Date().toISOString(),
          retries: 0,
        })
      }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['sales-pipeline'] }),
  })

  const deleteMut = useMutation({
    mutationFn: ({ id, updatedAt }: { id: string; updatedAt?: string | null }) =>
      deleteLead(id, updatedAt),
    onMutate: async ({ id }) => {
      await qc.cancelQueries({ queryKey: ['sales-pipeline'] })
      const prev = qc.getQueryData<Record<string, SalesLead[]>>(['sales-pipeline'])
      qc.setQueryData(['sales-pipeline'], (old: Record<string, SalesLead[]> | undefined) => {
        if (!old) return old
        const next: Record<string, SalesLead[]> = {}
        for (const [stage, leads] of Object.entries(old)) {
          next[stage] = leads.filter((l) => l.id !== id)
        }
        return next
      })
      return { prev }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(['sales-pipeline'], ctx.prev)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['sales-pipeline'] }),
  })

  const openCreate = () => {
    setForm({ companyName: '', contactPerson: '', estimatedValue: '', closeTargetDate: '' })
    setEditing(null)
    setSheet('create')
  }

  const openEdit = (lead: SalesLead) => {
    setEditing(lead)
    setForm({
      companyName: lead.companyName,
      contactPerson: lead.contactPerson,
      estimatedValue: lead.estimatedValue != null ? String(lead.estimatedValue) : '',
      closeTargetDate: lead.closeTargetDate || '',
    })
    setSheet('edit')
  }

  const advanceStage = (lead: SalesLead) => {
    const idx = PIPELINE_STAGES.indexOf(lead.stage as (typeof PIPELINE_STAGES)[number])
    const next = PIPELINE_STAGES[Math.min(PIPELINE_STAGES.length - 1, Math.max(0, idx) + 1)]
    if (next && next !== lead.stage) {
      updateMut.mutate({ id: lead.id, patch: { stage: next, updatedAt: lead.updatedAt } })
    }
  }

  const onSubmit = () => {
    const payload = {
      companyName: form.companyName.trim(),
      contactPerson: form.contactPerson.trim(),
      estimatedValue: form.estimatedValue ? Number(form.estimatedValue) : null,
      closeTargetDate: form.closeTargetDate.trim() || null,
    }
    if (!payload.companyName || !payload.contactPerson) {
      Alert.alert('Required', 'Company and contact are required')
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

  const stages = useMemo(() => q.data || {}, [q.data])

  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      <ScrollView
        contentContainerStyle={styles.pad}
        refreshControl={
          <RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />
        }
      >
        <SectionHeader
          title="Sales pipeline"
          subtitle="Swipe right to edit · left to delete · tap stage to advance"
        />
        {q.isLoading ? <SkeletonCard /> : null}
        {q.isError ? (
          <ErrorRetry message="Could not load pipeline" onRetry={() => void q.refetch()} />
        ) : null}
        {!q.isLoading && !q.isError
          ? PIPELINE_STAGES.map((stage) => {
              const leads = stages[stage] || []
              return (
                <View key={stage} style={{ marginBottom: 18 }}>
                  <Text style={[styles.stage, { color: tokens.secondary }]}>
                    {stage.toUpperCase()} · {leads.length}
                  </Text>
                  {leads.length === 0 ? (
                    <Text style={{ color: tokens.textMuted, marginTop: 6 }}>No leads</Text>
                  ) : (
                    leads.map((lead, i) => (
                      <View key={lead.id} style={{ marginTop: 10 }}>
                        <SwipeableRecordCard
                          index={i}
                          icon="briefcase"
                          title={lead.companyName}
                          fields={[
                            { label: 'CONTACT', value: lead.contactPerson },
                            {
                              label: 'EST. VALUE',
                              value:
                                lead.estimatedValue != null
                                  ? formatMoney(lead.estimatedValue)
                                  : '—',
                            },
                            {
                              label: 'CLOSE TARGET',
                              value: lead.closeTargetDate || '—',
                            },
                          ]}
                          onEdit={() => openEdit(lead)}
                          onDelete={() =>
                            Alert.alert('Delete lead?', lead.companyName, [
                              { text: 'Cancel', style: 'cancel' },
                              {
                                text: 'Delete',
                                style: 'destructive',
                                onPress: () =>
                                  deleteMut.mutate({
                                    id: lead.id,
                                    updatedAt: lead.updatedAt,
                                  }),
                              },
                            ])
                          }
                        />
                        <Pressable
                          onPress={() => advanceStage(lead)}
                          style={styles.advance}
                          accessibilityRole="button"
                        >
                          <Text style={{ color: tokens.primary, fontWeight: '700', fontSize: 13 }}>
                            Advance stage
                          </Text>
                        </Pressable>
                      </View>
                    ))
                  )}
                </View>
              )
            })
          : null}
        {!q.isLoading &&
        !q.isError &&
        PIPELINE_STAGES.every((s) => !(stages[s] || []).length) ? (
          <EmptyState title="No leads yet" message="Tap + New Lead to capture a target" />
        ) : null}
      </ScrollView>

      <Fab label="+ New Lead" onPress={openCreate} />

      <BottomSheet
        visible={sheet != null}
        title={sheet === 'create' ? 'Create lead' : 'Update lead'}
        onClose={() => setSheet(null)}
        footer={
          <PrimaryButton
            label={sheet === 'create' ? 'Create' : 'Save'}
            loading={createMut.isPending || updateMut.isPending}
            onPress={onSubmit}
          />
        }
      >
        <FormLabel>COMPANY NAME</FormLabel>
        <FormInput
          value={form.companyName}
          onChangeText={(companyName) => setForm((f) => ({ ...f, companyName }))}
          placeholder="Acme Logistics"
        />
        <FormLabel>CONTACT PERSON</FormLabel>
        <FormInput
          value={form.contactPerson}
          onChangeText={(contactPerson) => setForm((f) => ({ ...f, contactPerson }))}
          placeholder="Jane Doe"
        />
        <FormLabel>ESTIMATED VALUE</FormLabel>
        <FormInput
          value={form.estimatedValue}
          onChangeText={(estimatedValue) => setForm((f) => ({ ...f, estimatedValue }))}
          keyboardType="decimal-pad"
          placeholder="25000"
        />
        <FormLabel>CLOSE TARGET DATE</FormLabel>
        <FormInput
          value={form.closeTargetDate}
          onChangeText={(closeTargetDate) => setForm((f) => ({ ...f, closeTargetDate }))}
          placeholder="2026-09-30"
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
  stage: { fontSize: 11, fontWeight: '800', letterSpacing: 1.4 },
  advance: { marginTop: 6, minHeight: 44, justifyContent: 'center' },
})
