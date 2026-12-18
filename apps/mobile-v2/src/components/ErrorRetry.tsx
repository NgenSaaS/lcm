import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'
import { AppIcon } from './AppIcon'

export function ErrorRetry({
  message,
  onRetry,
}: {
  message?: string
  onRetry: () => void
}) {
  const { tokens } = useTheme()
  return (
    <View style={styles.wrap}>
      <AppIcon name="exclamation-circle" size={22} color={tokens.danger} />
      <Text style={[styles.msg, { color: tokens.danger, fontFamily: tokens.fontSans }]}>
        {message || 'Something went wrong'}
      </Text>
      <Pressable
        onPress={onRetry}
        style={[styles.btn, { backgroundColor: tokens.primary, borderRadius: tokens.radius }]}
        accessibilityRole="button"
        accessibilityLabel="Retry"
      >
        <AppIcon name="refresh" size={14} color={tokens.primaryContrast} />
        <Text style={[styles.btnText, { color: tokens.primaryContrast, fontFamily: tokens.fontSansBold }]}>
          Retry
        </Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { padding: 24, alignItems: 'center', gap: 12 },
  msg: { textAlign: 'center', fontSize: 14 },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    minHeight: 44,
  },
  btnText: { fontWeight: '700' },
})
