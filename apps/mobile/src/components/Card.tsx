import React from 'react'
import { Pressable, StyleSheet, View, ViewStyle } from 'react-native'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { useTheme } from '../theme/ThemeProvider'

type Props = {
  children: React.ReactNode
  style?: ViewStyle
  onPress?: () => void
  index?: number
  elevated?: boolean
}

export function Card({ children, style, onPress, index = 0, elevated }: Props) {
  const { tokens, motion } = useTheme()
  const body = (
    <Animated.View
      entering={FadeInDown.delay(index * 60 * motion).springify().damping(18)}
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
      {children}
    </Animated.View>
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
  },
})
