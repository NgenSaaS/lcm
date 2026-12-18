import React from 'react'
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'

/** 409 Conflict — Overwrite Cloud Data vs Discard Mobile Changes (NFR 5.2). */
export function ConflictModal({
  visible,
  detail,
  onOverwrite,
  onDiscard,
}: {
  visible: boolean
  detail?: string
  onOverwrite: () => void
  onDiscard: () => void
}) {
  const { tokens } = useTheme()
  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={styles.backdrop}>
        <View
          style={[
            styles.card,
            { backgroundColor: tokens.surface, borderColor: tokens.border },
          ]}
        >
          <Text style={[styles.title, { color: tokens.text }]}>Sync conflict</Text>
          <Text style={{ color: tokens.textMuted, lineHeight: 20 }}>
            {detail ||
              'This record changed on the server while you were offline. Choose how to resolve.'}
          </Text>
          <Pressable
            onPress={onOverwrite}
            style={[styles.btn, { backgroundColor: tokens.primary }]}
            accessibilityRole="button"
          >
            <Text style={{ color: tokens.primaryContrast, fontWeight: '700' }}>
              Overwrite cloud data
            </Text>
          </Pressable>
          <Pressable
            onPress={onDiscard}
            style={[styles.btn, { borderColor: tokens.border, borderWidth: 1 }]}
            accessibilityRole="button"
          >
            <Text style={{ color: tokens.text, fontWeight: '700' }}>Discard mobile changes</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 20,
    gap: 12,
  },
  title: { fontSize: 18, fontWeight: '800' },
  btn: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    paddingVertical: 12,
  },
})
