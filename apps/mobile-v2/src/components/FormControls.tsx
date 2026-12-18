import React from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'
import { AppIcon } from './AppIcon'
import { hapticTap } from '../ui/haptics'

export function FormLabel({ children }: { children: string }) {
  const { tokens } = useTheme()
  return (
    <Text style={[styles.label, { color: tokens.textMuted, fontFamily: tokens.fontMono }]}>
      {children}
    </Text>
  )
}

export function FormInput(props: React.ComponentProps<typeof TextInput>) {
  const { tokens } = useTheme()
  return (
    <TextInput
      placeholderTextColor={tokens.textMuted}
      {...props}
      style={[
        styles.input,
        {
          color: tokens.text,
          borderColor: tokens.border,
          backgroundColor: tokens.bg,
          borderRadius: tokens.radius,
          fontFamily: tokens.fontSans,
        },
        props.style,
      ]}
    />
  )
}

export function PrimaryButton({
  label,
  onPress,
  loading,
  disabled,
}: {
  label: string
  onPress: () => void
  loading?: boolean
  disabled?: boolean
}) {
  const { tokens } = useTheme()
  return (
    <Pressable
      onPress={() => {
        hapticTap()
        onPress()
      }}
      disabled={disabled || loading}
      style={[
        styles.cta,
        {
          backgroundColor: tokens.primary,
          borderRadius: tokens.radius,
          opacity: disabled || loading ? 0.5 : 1,
        },
      ]}
      accessibilityRole="button"
    >
      {loading ? (
        <ActivityIndicator color={tokens.primaryContrast} />
      ) : (
        <Text style={{ color: tokens.primaryContrast, fontWeight: '700', fontFamily: tokens.fontSansBold }}>
          {label}
        </Text>
      )}
    </Pressable>
  )
}

export function SecondaryButton({
  label,
  onPress,
  disabled,
}: {
  label: string
  onPress: () => void
  disabled?: boolean
}) {
  const { tokens } = useTheme()
  return (
    <Pressable
      onPress={() => {
        hapticTap()
        onPress()
      }}
      disabled={disabled}
      style={[
        styles.cta,
        {
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: tokens.border,
          backgroundColor: tokens.surface,
          borderRadius: tokens.radius,
          opacity: disabled ? 0.5 : 1,
        },
      ]}
      accessibilityRole="button"
    >
      <Text style={{ color: tokens.text, fontWeight: '700', fontFamily: tokens.fontSansBold }}>
        {label}
      </Text>
    </Pressable>
  )
}

export function DangerButton({
  label,
  onPress,
  loading,
  disabled,
}: {
  label: string
  onPress: () => void
  loading?: boolean
  disabled?: boolean
}) {
  const { tokens } = useTheme()
  return (
    <Pressable
      onPress={() => {
        hapticTap()
        onPress()
      }}
      disabled={disabled || loading}
      style={[
        styles.cta,
        {
          backgroundColor: tokens.danger,
          borderRadius: tokens.radius,
          opacity: disabled || loading ? 0.5 : 1,
        },
      ]}
      accessibilityRole="button"
    >
      {loading ? (
        <ActivityIndicator color="#fff" />
      ) : (
        <Text style={{ color: '#fff', fontWeight: '700', fontFamily: tokens.fontSansBold }}>
          {label}
        </Text>
      )}
    </Pressable>
  )
}

export function Fab({ label, onPress }: { label: string; onPress: () => void }) {
  const { tokens } = useTheme()
  return (
    <Pressable
      onPress={() => {
        hapticTap()
        onPress()
      }}
      style={[styles.fab, { backgroundColor: tokens.primary, borderRadius: tokens.radius }]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <AppIcon name="plus" size={16} color={tokens.primaryContrast} />
      <Text
        style={{
          color: tokens.primaryContrast,
          fontWeight: '800',
          fontSize: 15,
          fontFamily: tokens.fontSansBold,
        }}
      >
        {label.replace(/^\+\s*/, '')}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  label: { fontSize: 10, fontWeight: '700', letterSpacing: 1.2, marginBottom: 8, marginTop: 12 },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 14,
    fontSize: 16,
    minHeight: 48,
  },
  cta: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    paddingVertical: 14,
  },
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 20,
    paddingHorizontal: 18,
    paddingVertical: 14,
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    elevation: 4,
    shadowColor: '#0f172a',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
})
