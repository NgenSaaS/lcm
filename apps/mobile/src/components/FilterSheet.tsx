import React from 'react'
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'

const PRESETS = [
  { id: 'this_month', label: 'This month' },
  { id: 'last_month', label: 'Last month' },
  { id: 'this_quarter', label: 'This quarter' },
  { id: 'ytd', label: 'Year to date' },
  { id: 'last_12', label: 'Last 12 months' },
]

export function FilterSheet({
  visible,
  selected,
  onSelect,
  onClose,
}: {
  visible: boolean
  selected: string
  onSelect: (id: string) => void
  onClose: () => void
}) {
  const { tokens } = useTheme()
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: tokens.surface,
              borderColor: tokens.border,
              borderRadius: tokens.radius,
            },
          ]}
        >
          <Text style={[styles.title, { color: tokens.text }]}>Date range</Text>
          {PRESETS.map((p) => {
            const active = p.id === selected
            return (
              <Pressable
                key={p.id}
                onPress={() => {
                  onSelect(p.id)
                  onClose()
                }}
                style={[
                  styles.row,
                  {
                    borderColor: active ? tokens.primary : tokens.border,
                    backgroundColor: active ? tokens.primarySoft : tokens.surface,
                    borderRadius: tokens.radius,
                  },
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text style={{ color: tokens.text, fontWeight: active ? '700' : '500' }}>
                  {p.label}
                </Text>
              </Pressable>
            )
          })}
        </View>
      </View>
    </Modal>
  )
}

export const REPORT_PRESETS = PRESETS

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15,23,42,0.45)',
  },
  sheet: {
    borderTopWidth: StyleSheet.hairlineWidth,
    padding: 20,
    paddingBottom: 36,
    gap: 10,
  },
  title: { fontSize: 16, fontWeight: '700', marginBottom: 8 },
  row: {
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    minHeight: 48,
    justifyContent: 'center',
  },
})
