import React from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import { useTheme } from '../theme/ThemeProvider'

export function SkeletonCard({ height = 100 }: { height?: number }) {
  const { tokens } = useTheme()
  const opacity = useSharedValue(0.4)
  React.useEffect(() => {
    opacity.value = withRepeat(withTiming(1, { duration: 700 }), -1, true)
  }, [opacity])
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }))
  return (
    <Animated.View
      style={[
        styles.box,
        style,
        {
          height,
          backgroundColor: tokens.border,
          borderRadius: tokens.radius,
        },
      ]}
    />
  )
}

export function SkeletonGrid() {
  return (
    <View style={styles.grid}>
      <View style={styles.half}>
        <SkeletonCard height={108} />
      </View>
      <View style={styles.half}>
        <SkeletonCard height={108} />
      </View>
      <View style={styles.half}>
        <SkeletonCard height={108} />
      </View>
      <View style={styles.half}>
        <SkeletonCard height={108} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  box: { marginBottom: 0 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  half: { width: '48%', marginBottom: 12 },
})
