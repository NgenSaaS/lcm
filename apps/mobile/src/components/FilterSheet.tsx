import React from 'react'
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'

const PRESETS = [
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: 'qtd', label: 'Quarter to date' },
  { id: 'ytd', label: 'Year to date' },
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
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[styles.sheet, { backgroundColor: tokens.surface, borderColor: tokens.border }]}
          onPress={(e) => e.stopPropagation()}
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
                    backgroundColor: active ? tokens.bg : tokens.surface,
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
        </Pressable>
      </Pressable>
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
