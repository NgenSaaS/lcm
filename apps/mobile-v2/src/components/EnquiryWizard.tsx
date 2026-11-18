import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import {
  ENQUIRY_TEMPLATE_OPTIONS,
  SteppedEnquiryDraft,
  emptyEnquiryLine,
} from '../domain/enquiry'
import { clientLabel } from '../domain/enquiry'
import { asArray } from '../utils/safe'
import { useTheme } from '../theme/ThemeProvider'
import { FormInput, FormLabel, PrimaryButton, SecondaryButton } from './FormControls'
import { hapticTap } from '../ui/haptics'

const STEPS = ['Client', 'Lane', 'Cargo', 'Pricing']

export function EnquiryWizard({
  draft,
  setDraft,
  clients,
  pricers,
  formError,
  step,
  setStep,
  onSubmit,
  submitting,
  submitLabel,
}: {
  draft: SteppedEnquiryDraft
  setDraft: React.Dispatch<React.SetStateAction<SteppedEnquiryDraft>>
  clients: Record<string, any>[]
  pricers: Record<string, any>[]
  formError: string
  step: number
  setStep: (n: number) => void
  onSubmit: () => void
  submitting?: boolean
  submitLabel: string
}) {
  const { tokens } = useTheme()
  const [clientPick, setClientPick] = React.useState('')
  const selected = clients.find((c) => String(c.id) === draft.clientId)
  const clientChoices = asArray<Record<string, any>>(clients)
    .filter((c) => {
      const needle = clientPick.trim().toLowerCase()
      if (!needle) return true
      return `${c.clientName || ''} ${c.companyName || ''}`.toLowerCase().includes(needle)
    })
    .slice(0, 12)

  return (
    <View>
      <Text style={[styles.step, { color: tokens.textMuted, fontFamily: tokens.fontMono }]}>
        STEP {step + 1} / 4 · {STEPS[step]}
      </Text>

      {step === 0 ? (
        <>
          {selected ? (
            <Text style={{ color: tokens.text, fontWeight: '700', marginBottom: 8 }}>
              {clientLabel(selected)}
            </Text>
          ) : null}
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
          <FormLabel>SERVICE</FormLabel>
          <View style={styles.wrap}>
            {ENQUIRY_TEMPLATE_OPTIONS.map((o) => {
              const on = draft.enquiryTemplate === o.value
              return (
                <Pressable
                  key={o.value}
                  onPress={() => {
                    hapticTap()
                    setDraft((d) => ({ ...d, enquiryTemplate: o.value }))
                  }}
                  style={[
                    styles.chip,
                    {
                      borderColor: on ? tokens.primary : tokens.border,
                      backgroundColor: on ? tokens.primarySoft : tokens.bg,
                    },
                  ]}
                >
                  <Text style={{ color: on ? tokens.primary : tokens.textMuted, fontWeight: '700', fontSize: 12 }}>
                    {o.label}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        </>
      ) : null}

      {step === 1 ? (
        <>
          <FormLabel>ORIGIN</FormLabel>
          <FormInput
            value={draft.origin}
            onChangeText={(origin) => setDraft((d) => ({ ...d, origin }))}
            placeholder="POL / origin city"
          />
          <FormLabel>DESTINATION</FormLabel>
          <FormInput
            value={draft.dest}
            onChangeText={(dest) => setDraft((d) => ({ ...d, dest }))}
            placeholder="POD / destination city"
          />
        </>
      ) : null}

      {step === 2 ? (
        <>
          <FormLabel>CARGO SUMMARY</FormLabel>
          <FormInput
            value={draft.cargoSummary}
            onChangeText={(cargoSummary) => setDraft((d) => ({ ...d, cargoSummary }))}
            placeholder="Commodity / packages"
          />
          <FormLabel>INDICATION / TARGET BUDGET</FormLabel>
          <FormInput
            value={draft.targetBudget}
            onChangeText={(targetBudget) => setDraft((d) => ({ ...d, targetBudget }))}
            keyboardType="decimal-pad"
            placeholder="18500"
          />
          <FormLabel>NOTES</FormLabel>
          <FormInput
            value={draft.notes}
            onChangeText={(notes) => setDraft((d) => ({ ...d, notes }))}
            placeholder="Internal notes"
            multiline
          />
        </>
      ) : null}

      {step === 3 ? (
        <>
          <FormLabel>LINE ITEMS</FormLabel>
          {draft.lineItems.map((li, idx) => (
            <View key={li.id} style={[styles.line, { borderColor: tokens.border }]}>
              <FormInput
                value={li.description}
                onChangeText={(description) =>
                  setDraft((d) => {
                    const lineItems = [...d.lineItems]
                    lineItems[idx] = { ...lineItems[idx], description }
                    return { ...d, lineItems }
                  })
                }
                placeholder="Description"
              />
              <FormInput
                value={li.quantity}
                onChangeText={(quantity) =>
                  setDraft((d) => {
                    const lineItems = [...d.lineItems]
                    lineItems[idx] = { ...lineItems[idx], quantity }
                    return { ...d, lineItems }
                  })
                }
                keyboardType="decimal-pad"
                placeholder="Qty"
                style={{ marginTop: 8 }}
              />
              {draft.lineItems.length > 1 ? (
                <Pressable
                  onPress={() =>
                    setDraft((d) => ({ ...d, lineItems: d.lineItems.filter((_, i) => i !== idx) }))
                  }
                  style={{ minHeight: 40, justifyContent: 'center' }}
                >
                  <Text style={{ color: tokens.danger, fontWeight: '700' }}>Remove line</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
          <Pressable
            onPress={() => setDraft((d) => ({ ...d, lineItems: [...d.lineItems, emptyEnquiryLine()] }))}
            style={{ minHeight: 44, justifyContent: 'center' }}
          >
            <Text style={{ color: tokens.primary, fontWeight: '700' }}>Add line item</Text>
          </Pressable>
          <FormLabel>ASSIGN PRICING</FormLabel>
          {pricers.length === 0 ? (
            <Text style={{ color: tokens.textMuted }}>No pricing users found.</Text>
          ) : (
            <View style={styles.wrap}>
              {pricers.map((u) => {
                const uid = String(u.id)
                const on = draft.assignedPricingUserIds.includes(uid)
                return (
                  <Pressable
                    key={uid}
                    onPress={() => {
                      hapticTap()
                      setDraft((d) => ({
                        ...d,
                        assignedPricingUserIds: on
                          ? d.assignedPricingUserIds.filter((x) => x !== uid)
                          : [...d.assignedPricingUserIds, uid],
                      }))
                    }}
                    style={[
                      styles.chip,
                      {
                        borderColor: on ? tokens.primary : tokens.border,
                        backgroundColor: on ? tokens.primarySoft : tokens.bg,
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
        </>
      ) : null}

      {formError ? <Text style={{ color: tokens.danger, marginTop: 8 }}>{formError}</Text> : null}

      <View style={styles.nav}>
        {step > 0 ? <SecondaryButton label="Back" onPress={() => setStep(step - 1)} /> : null}
        {step < 3 ? (
          <PrimaryButton
            label="Next"
            onPress={() => setStep(step + 1)}
            disabled={step === 0 && !draft.clientId}
          />
        ) : (
          <PrimaryButton label={submitLabel} onPress={onSubmit} loading={submitting} />
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  step: { fontSize: 10, fontWeight: '700', letterSpacing: 1.4, marginBottom: 8 },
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
  line: { borderWidth: StyleSheet.hairlineWidth, padding: 10, marginTop: 8 },
  nav: { marginTop: 16, gap: 8 },
})
