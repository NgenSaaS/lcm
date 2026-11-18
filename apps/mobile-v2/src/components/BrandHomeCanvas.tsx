import React from 'react'
import {
  Image,
  ImageBackground,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme } from '../theme/ThemeProvider'
import { BrandTagline, BrandWordmark } from './BrandMark'

const iconMark = require('../../assets/brand/icon-mark.png')
const sceneLight = require('../../assets/brand/splash-scene-light.png')
const sceneDark = require('../../assets/brand/splash-scene-dark.png')

export function BrandHomeCanvas({
  children,
  compact,
  overlay,
}: {
  children?: React.ReactNode
  compact?: boolean
  overlay?: React.ReactNode
}) {
  const { isDark, tokens } = useTheme()
  const insets = useSafeAreaInsets()
  const scene = isDark ? sceneDark : sceneLight

  if (compact) {
    return (
      <View style={[styles.compactWrap, { backgroundColor: tokens.bg }]}>
        <ImageBackground source={scene} style={styles.compactHero} resizeMode="cover">
          <LinearGradient
            colors={
              isDark
                ? ['rgba(11,43,91,0.55)', 'rgba(11,43,91,0.15)', 'rgba(11,26,54,0.92)']
                : ['rgba(255,255,255,0.88)', 'rgba(230,244,255,0.35)', 'rgba(242,246,251,0.96)']
            }
            style={[styles.compactInner, { paddingTop: 12 }]}
          >
            <Image source={iconMark} style={styles.compactMark} resizeMode="contain" />
            <BrandWordmark compact />
            <BrandTagline compact />
            {overlay}
          </LinearGradient>
        </ImageBackground>
        <View style={{ flex: 1 }}>{children}</View>
      </View>
    )
  }

  return (
    <ImageBackground source={scene} style={styles.flex} resizeMode="cover">
      <LinearGradient
        colors={
          isDark
            ? ['rgba(11,43,91,0.72)', 'rgba(11,43,91,0.28)', 'rgba(11,26,54,0.55)']
            : ['rgba(255,255,255,0.92)', 'rgba(255,255,255,0.35)', 'rgba(230,244,255,0.2)']
        }
        style={styles.flex}
      >
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            contentContainerStyle={[
              styles.fullPad,
              { paddingTop: insets.top + 28, paddingBottom: insets.bottom + 28 },
            ]}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.heroBlock}>
              <Image source={iconMark} style={styles.mark} resizeMode="contain" />
              <BrandWordmark large />
              <BrandTagline />
            </View>
            {overlay}
            {children}
          </ScrollView>
        </KeyboardAvoidingView>
      </LinearGradient>
    </ImageBackground>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  fullPad: { flexGrow: 1, paddingHorizontal: 20, justifyContent: 'space-between' },
  heroBlock: { alignItems: 'center', paddingTop: 12, paddingBottom: 24 },
  mark: { width: 112, height: 112, marginBottom: 8 },
  compactWrap: { flex: 1 },
  compactHero: { minHeight: 168, width: '100%' },
  compactInner: { minHeight: 168, alignItems: 'center', justifyContent: 'center', paddingBottom: 16 },
  compactMark: { width: 56, height: 56, marginBottom: 4 },
})
