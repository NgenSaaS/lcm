import React from 'react'
import { Pressable, StyleSheet, View, ViewStyle } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'

type Props = {
  children: React.ReactNode
  style?: ViewStyle
  onPress?: () => void
  index?: number
  elevated?: boolean
}

export function Card({ children, style, onPress, elevated }: Props) {
  const { tokens } = useTheme()
  const body = (
    <View
      style={[
        styles.card,
        {
          backgroundColor: elevated ? tokens.surfaceElevated : tokens.surface,
          borderColor: tokens.border,
          borderRadius: tokens.radius,
        },
        style,
      ]}
    >
      <View style={[styles.accent, { backgroundColor: tokens.primary }]} />
      {children}
    </View>
  )
  if (onPress) {
    return (
      <Pressable onPress={onPress} accessibilityRole="button">
        {body}
      </Pressable>
    )
  }
  return body
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    paddingTop: 14,
    overflow: 'hidden',
  },
  accent: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2,
  },
})
