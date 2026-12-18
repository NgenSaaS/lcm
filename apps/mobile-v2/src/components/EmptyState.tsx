import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'
import { AppIcon, AppIconName } from './AppIcon'

export function EmptyState({
  title,
  message,
  icon = 'inbox',
}: {
  title: string
  message?: string
  icon?: AppIconName
}) {
  const { tokens } = useTheme()
  return (
    <View style={styles.wrap}>
      <AppIcon name={icon} size={28} color={tokens.icon} />
      <Text style={[styles.title, { color: tokens.text, fontFamily: tokens.fontSansBold }]}>
        {title}
      </Text>
      {message ? (
        <Text style={[styles.msg, { color: tokens.textMuted, fontFamily: tokens.fontSans }]}>
          {message}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { paddingVertical: 32, alignItems: 'center', gap: 8 },
  title: { fontSize: 16, fontWeight: '700' },
  msg: { marginTop: 4, fontSize: 13, textAlign: 'center', paddingHorizontal: 24 },
})
