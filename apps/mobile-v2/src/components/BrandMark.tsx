import React from 'react'
import { Image, StyleSheet, Text, View } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'
import { BRAND } from '../theme/tokens'

const iconMark = require('../../assets/brand/icon-mark.png')

export const BRAND_TAGLINE = 'LOGISTICS • CRM • MULTITENANT'

export function BrandWordmark({
  large,
  compact,
}: {
  large?: boolean
  compact?: boolean
}) {
  const { tokens, isDark } = useTheme()
  const ngenColor = isDark ? BRAND.wordmarkNgenDark : tokens.navy || BRAND.wordmarkNgenLight
  const size = compact ? 22 : large ? 36 : 26
  return (
    <Text
      style={[
        styles.wordmark,
        { fontSize: size, lineHeight: size + 6, fontFamily: tokens.fontSansBold },
      ]}
      accessibilityRole="header"
    >
      <Text style={{ color: ngenColor }}>Ngen</Text>
      <Text style={{ color: tokens.brandRed || BRAND.wordmarkSaas }}>SaaS</Text>
    </Text>
  )
}

export function BrandTagline({ compact }: { compact?: boolean }) {
  const { tokens, isDark } = useTheme()
  const color = isDark ? '#E8F1FF' : tokens.navy || BRAND.navy
  return (
    <Text
      style={[
        styles.tagline,
        { color, fontSize: compact ? 9 : 11, fontFamily: tokens.fontSansMedium },
      ]}
    >
      LOGISTICS
      <Text style={{ color: tokens.brandRed || BRAND.danger }}> • </Text>
      CRM
      <Text style={{ color: tokens.brandRed || BRAND.danger }}> • </Text>
      MULTITENANT
    </Text>
  )
}

export function BrandMark({
  name,
  logoUrl,
  large,
  showWordmark = true,
}: {
  name?: string | null
  logoUrl?: string | null
  large?: boolean
  showWordmark?: boolean
}) {
  const { tokens } = useTheme()
  const size = large ? 72 : 40
  const tenantLogo = Boolean(logoUrl)
  return (
    <View style={styles.row}>
      <Image
        source={tenantLogo ? { uri: String(logoUrl) } : iconMark}
        style={{ width: size, height: size }}
        resizeMode="contain"
        accessibilityLabel={`${name || 'NgenSaaS'} logo`}
      />
      {showWordmark ? (
        <View style={{ flexShrink: 1 }}>
          {tenantLogo && name ? (
            <Text
              style={[
                styles.tenantName,
                large && styles.tenantNameLg,
                { color: tokens.text, fontFamily: tokens.fontSansBold },
              ]}
              numberOfLines={1}
            >
              {name}
            </Text>
          ) : (
            <>
              <BrandWordmark large={large} compact={!large} />
              {large ? <BrandTagline compact /> : null}
            </>
          )}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  wordmark: { fontWeight: '800', letterSpacing: -0.6 },
  tagline: {
    fontWeight: '700',
    letterSpacing: 1.4,
    marginTop: 4,
  },
  tenantName: { fontSize: 16, fontWeight: '700' },
  tenantNameLg: { fontSize: 22 },
})
