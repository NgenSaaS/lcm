import React from 'react'
import { Image, StyleSheet, Text, View } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'

export function BrandMark({
  name,
  logoUrl,
  large,
}: {
  name?: string | null
  logoUrl?: string | null
  large?: boolean
}) {
  const { tokens } = useTheme()
  return (
    <View style={styles.row}>
      {logoUrl ? (
        <Image
          source={{ uri: logoUrl }}
          style={[styles.logo, large && styles.logoLg]}
          resizeMode="contain"
          accessibilityLabel={`${name || 'Workspace'} logo`}
        />
      ) : (
        <View
          style={[
            styles.fallback,
            large && styles.logoLg,
            { backgroundColor: tokens.primary },
          ]}
        >
          <Text style={[styles.fallbackText, { color: tokens.primaryContrast }]}>
            {(name || 'L').slice(0, 1).toUpperCase()}
          </Text>
        </View>
      )}
      <Text
        style={[styles.name, large && styles.nameLg, { color: tokens.text }]}
        numberOfLines={1}
      >
        {name || 'Boss Console'}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logo: { width: 36, height: 36 },
  logoLg: { width: 56, height: 56 },
  fallback: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackText: { fontWeight: '800', fontSize: 16 },
  name: { fontSize: 16, fontWeight: '700', flexShrink: 1 },
  nameLg: { fontSize: 22 },
})
