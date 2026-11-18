import React from 'react'
import { Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native'
import { useTheme } from '../theme/ThemeProvider'
import { AppIcon, AppIconName } from './AppIcon'

type Field = { label?: string; value: string }

type Props = {
  icon?: AppIconName
  badge?: string
  title: string
  fields: Field[]
  onPress?: () => void
  footer?: React.ReactNode
  style?: ViewStyle
  index?: number
}

export function RecordCard({
  icon,
  badge,
  title,
  fields,
  onPress,
  footer,
  style,
  index: _index = 0,
}: Props) {
  const { tokens } = useTheme()
  const shown = fields.slice(0, 4)

  const body = (
    <View
      style={[
        styles.card,
        {
          backgroundColor: tokens.surface,
          borderColor: tokens.border,
          borderRadius: tokens.radius,
        },
        style,
      ]}
    >
      <View style={[styles.accent, { backgroundColor: tokens.primary }]} />
      <View style={styles.header}>
        {icon ? <AppIcon name={icon} size={16} color={tokens.secondary} /> : null}
        {badge ? (
          <Text style={[styles.badge, { color: tokens.secondary, fontFamily: tokens.fontMono }]}>
            {badge}
          </Text>
        ) : null}
        <Text
          style={[styles.title, { color: tokens.text, fontFamily: tokens.fontSansBold }]}
          numberOfLines={1}
        >
          {title}
        </Text>
        <AppIcon name="chevron-right" size={12} color={tokens.icon} />
      </View>
      <View style={styles.body}>
        {shown.map((f, i) => (
          <View key={`${f.label || ''}-${i}`} style={styles.field}>
            {f.label ? (
              <Text style={[styles.fieldLabel, { color: tokens.textMuted, fontFamily: tokens.fontMono }]}>
                {f.label.toUpperCase()}
              </Text>
            ) : null}
            <Text
              style={[styles.fieldValue, { color: tokens.text, fontFamily: tokens.fontSansBold }]}
              numberOfLines={2}
            >
              {f.value}
            </Text>
          </View>
        ))}
      </View>
      {footer ? (
        <View style={[styles.footer, { borderTopColor: tokens.border }]}>{footer}</View>
      ) : null}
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
    overflow: 'hidden',
  },
  accent: { height: 2, width: '100%' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 8,
  },
  badge: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  title: { flex: 1, fontSize: 15, fontWeight: '800', letterSpacing: -0.2 },
  body: { paddingHorizontal: 16, paddingBottom: 14, gap: 10 },
  field: { gap: 2 },
  fieldLabel: { fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  fieldValue: { fontSize: 18, fontWeight: '700', letterSpacing: -0.3 },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
})
