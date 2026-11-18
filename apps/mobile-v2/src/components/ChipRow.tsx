import React from 'react'
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'
import { hapticTap } from '../ui/haptics'

export function ChipRow({
  options,
  value,
  onChange,
  allLabel = 'All',
  showAll = true,
}: {
  options: readonly string[]
  value: string | null
  onChange: (next: string | null) => void
  allLabel?: string
  showAll?: boolean
}) {
  const { tokens } = useTheme()
  const chips: (string | null)[] = showAll ? [null, ...options] : [...options]
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
    >
      {chips.map((opt) => {
        const selected = value === opt
        const label = opt ?? allLabel
        return (
          <Pressable
            key={label}
            onPress={() => {
              hapticTap()
              onChange(opt)
            }}
            style={[
              styles.chip,
              {
                borderColor: selected ? tokens.primary : tokens.border,
                backgroundColor: selected ? tokens.primarySoft : tokens.surface,
                borderRadius: tokens.radius,
              },
            ]}
            accessibilityRole="button"
            accessibilityState={{ selected }}
          >
            <Text
              style={{
                color: selected ? tokens.primary : tokens.textMuted,
                fontFamily: tokens.fontSansMedium,
                fontSize: 13,
                fontWeight: '700',
              }}
            >
              {label}
            </Text>
          </Pressable>
        )
      })}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  row: { gap: 8, paddingVertical: 4, paddingRight: 8 },
  chip: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 36,
    justifyContent: 'center',
  },
})
